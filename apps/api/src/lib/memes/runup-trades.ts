// Every trade on runup.fun's markets and every coin's launch, in an index of this server's own (log-index.ts), saved in
// DATA_DIR. The first start takes about five minutes in the background, newest trades first.
import { getAddress } from 'viem'
import { UpstreamError } from '../http'
import { readData, writeData } from '../store'
import { COIN_LAUNCHED_TOPIC, RUNUP_FACTORY, TRADED_TOPIC } from './constants'
import { LogIndex, type Covered, type Log } from './log-index'
import { rpcMany } from './rpc'
import type { Hex } from './types'

/** `time`: unix s. `quote` holds the fee: added to what a buyer paid, taken from what a seller got. */
export type Trade = { block: number; logIndex: number; time: number; buy: boolean; quote: bigint; tokens: bigint; fee: bigint; trader: Hex; recipient: Hex; tx: Hex }
export type Launch = { block: number; time: number }

const FILE = 'memes-runup-trades.json'
/** The block before the factory's first launch (2026-10-02). */
export const FIRST_BLOCK = 185_540_000
/** Blocks in 24 h, with some to spare (0.6 s each). */
const DAY_BLOCKS = 160_000
const SAVE_GAP_MS = 60_000

/** A trade as saved: block, log index, time, buy, quote, tokens, fee, trader, recipient ('' when it's the trader), transaction. */
type Row = [number, number, number, 0 | 1, string, string, string, string, string, string]
type Saved = { version: number; covered: Covered; trades: Record<string, Row[]>; launches: Record<string, [block: number, time: number]> }

/** Lower-case market → its trades, oldest first. */
const trades = new Map<string, Trade[]>()
/** "<block>:<log index>" of every trade in `trades`. */
const seen = new Set<string>()
/** Coin index → its launch. */
const launches = new Map<number, Launch>()

const index = new LogIndex({
	name: 'runup trades',
	first: () => FIRST_BLOCK,
	filter: { topics: [[TRADED_TOPIC, COIN_LAUNCHED_TOPIC]] },
	add,
	changed,
})

// ---------- file ----------

let loaded: Promise<void> | undefined

const load = () =>
	(loaded ??= readData<Saved>(FILE).then((file) => {
		if (file?.version !== 2) return
		index.covered = file.covered
		for (const [market, rows] of Object.entries(file.trades)) {
			trades.set(
				market,
				rows.map(([block, logIndex, time, buy, quote, tokens, fee, trader, recipient, tx]) => ({ block, logIndex, time, buy: buy === 1, quote: BigInt(quote), tokens: BigInt(tokens), fee: BigInt(fee), trader: trader as Hex, recipient: (recipient || trader) as Hex, tx: tx as Hex })),
			)
			for (const [block, logIndex] of rows) seen.add(`${block}:${logIndex}`)
		}
		for (const [i, [block, time]] of Object.entries(file.launches)) launches.set(Number(i), { block, time })
	}))

let savedAt = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Saves after a change, at most once a minute (the file is a few MB). */
function changed() {
	saveTimer ??= setTimeout(
		() => {
			saveTimer = undefined
			savedAt = Date.now()
			const rows: Saved['trades'] = {}
			for (const [market, list] of trades)
				rows[market] = list.map((t) => [t.block, t.logIndex, t.time, t.buy ? 1 : 0, String(t.quote), String(t.tokens), String(t.fee), t.trader, t.recipient === t.trader ? '' : t.recipient, t.tx])
			void writeData(FILE, { version: 2, covered: index.covered, trades: rows, launches: Object.fromEntries([...launches].map(([i, l]) => [i, [l.block, l.time]])) } satisfies Saved)
		},
		Math.max(0, savedAt + SAVE_GAP_MS - Date.now()),
	)
}

// ---------- logs ----------

const word = (data: Hex, k: number) => BigInt(`0x${data.slice(2 + k * 64, 66 + k * 64)}`)
const address = (topic: Hex) => getAddress(`0x${topic.slice(26)}`)

/** Traded(trader, recipient, buy, quoteAmount, tokens, fee); undefined for another contract's event that only shares the topic. */
export function parseTraded(log: Log, time: number): Trade | undefined {
	if (log.topics[0] !== TRADED_TOPIC || log.topics.length !== 3 || log.data.length !== 2 + 4 * 64) return undefined
	return {
		block: Number(log.blockNumber),
		logIndex: Number(log.logIndex),
		time,
		buy: word(log.data, 0) === 1n,
		quote: word(log.data, 1),
		tokens: word(log.data, 2),
		fee: word(log.data, 3),
		trader: address(log.topics[1]!),
		recipient: address(log.topics[2]!),
		tx: log.transactionHash,
	}
}

/** The coin a CoinLaunched log of the factory is about; undefined for any other log. */
const launchedIndex = (log: Log) => (log.topics[0] === COIN_LAUNCHED_TOPIC && log.address.toLowerCase() === RUNUP_FACTORY.toLowerCase() && log.topics[1] ? Number(BigInt(log.topics[1])) : undefined)

const keyOf = (log: Log) => `${Number(log.blockNumber)}:${Number(log.logIndex)}`
const before = (a: Trade, b: Trade) => a.block - b.block || a.logIndex - b.logIndex

/** Adds the logs not known yet, each with its block's time (a log carries none). Throws when a time can't be read. */
async function add(logs: Log[]) {
	const fresh = logs.filter((log) => !seen.has(keyOf(log)) && !launches.has(launchedIndex(log) ?? -1))
	if (!fresh.length) return
	const times = await blockTimes([...new Set(fresh.map((log) => log.blockNumber))])
	const touched = new Set<Trade[]>()
	for (const log of fresh) {
		const time = times.get(log.blockNumber)!
		const launched = launchedIndex(log)
		if (launched !== undefined) launches.set(launched, { block: Number(log.blockNumber), time })
		const trade = parseTraded(log, time)
		if (!trade || seen.has(keyOf(log))) continue
		seen.add(keyOf(log))
		const market = log.address.toLowerCase()
		const list = trades.get(market) ?? []
		list.push(trade)
		trades.set(market, list)
		touched.add(list)
	}
	for (const list of touched) list.sort(before)
}

async function blockTimes(blocks: Hex[]): Promise<Map<Hex, number>> {
	const answers = await rpcMany<{ timestamp: Hex } | null>(
		blocks.map((b) => ({ method: 'eth_getBlockByNumber', params: [b, false] })),
		{ background: true },
	)
	return new Map(
		answers.map((a, i) => {
			if (a instanceof Error || !a) throw new UpstreamError(`EVM RPC block ${Number(blocks[i])}: ${a?.message ?? 'unknown'}`)
			return [blocks[i]!, Number(a.timestamp)]
		}),
	)
}

// ---------- reading ----------

/** Starts the index with the server. */
export const keepTrades = () => load().then(() => index.keep())

/** Brings the trades up to now. Throws when the node doesn't answer: what's known by then stays. */
export const followTrades = () => load().then(() => index.follow())

/** Whether every trade there ever was is in (once, until the first start is done, they aren't). */
export const tradesComplete = () => index.complete

/** Whether every trade of the last 24 h is in. */
export const lastDayComplete = () => index.hasLast(DAY_BLOCKS)

/** A market's trades, oldest first (while the index is filling: the newest of them). */
export const tradesOf = (market: Hex): readonly Trade[] => trades.get(market.toLowerCase()) ?? []

/** Every market that traded at `time` (unix s) or later, lower-case, and those trades. */
export function tradesSince(time: number): Map<string, Trade[]> {
	const out = new Map<string, Trade[]>()
	for (const [market, list] of trades) {
		const recent = list.slice(list.findLastIndex((t) => t.time < time) + 1)
		if (recent.length) out.set(market, recent)
	}
	return out
}

export const launchOf = (coin: number): Launch | undefined => launches.get(coin)
