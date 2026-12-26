// Who holds a runup coin. Its ERC-20 keeps its own balances and nobody lists them, so everyone who can have some is asked:
// the coin's own contracts, everyone who traded it, and, when those don't add up to the supply (coins were sent on to
// other wallets: 4 of the 300 coins that ever traded), everyone who got it by a transfer. That last list is an index of
// the coin's transfers, saved in DATA_DIR; the first time it takes a few minutes, and until then `missing` says how much
// of the supply nobody has been found for.
import { erc20Abi } from 'viem'
import { UpstreamError } from '../http'
import { readData, writeData } from '../store'
import { LogIndex, type Covered, type Log } from './log-index'
import { readMany } from './rpc'
import { FIRST_BLOCK, followTrades, launchOf, tradesComplete, tradesOf } from './runup-trades'
import type { Hex } from './types'

export type CoinHolders = {
	/** Biggest first, the coin's market (its curve, then its pool) among them. */
	owners: { address: Hex; amount: bigint }[]
	supply: bigint
	/** The part of the supply whose owners aren't known yet; 0 when it's next to nothing. */
	missing: bigint
}
/** `own`: its contracts and its creator. */
type Coin = { index: number; token: Hex; market: Hex; own: Hex[] }

const FILE = 'memes-runup-transfers.json'
const SAVE_GAP_MS = 60_000
/** How long an answer waits for the newest trades and transfers. */
const WAIT_MS = 3_000
/** Transfer(address indexed from, address indexed to, uint256 value). */
const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const CALLS = 500
/** Whether that much of the supply matters: a hundred-thousandth isn't worth reading a coin's whole history for. */
const matters = (missing: bigint, supply: bigint) => missing * 100_000n > supply

/** Everyone who ever got a coin by a transfer, lower-case. */
type Receivers = { who: Set<Hex>; index: LogIndex }
type Saved = { version: number; coins: Record<string, { covered: Covered; who: Hex[] }> }

/** By coin index. */
const receivers = new Map<number, Receivers>()

let loaded: Promise<Saved | undefined> | undefined
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Saves after a change, at most once a minute. */
function changed() {
	saveTimer ??= setTimeout(() => {
		saveTimer = undefined
		void writeData(FILE, { version: 1, coins: Object.fromEntries([...receivers].map(([i, r]) => [i, { covered: r.index.covered, who: [...r.who] }])) } satisfies Saved)
	}, SAVE_GAP_MS)
}

function open(coin: number, token: Hex, saved?: Saved['coins'][string]): Receivers {
	const who = new Set(saved?.who)
	const index = new LogIndex({
		name: `transfers of runup coin ${coin}`,
		// Nobody can have it before its launch.
		first: () => launchOf(coin)?.block ?? FIRST_BLOCK,
		filter: { address: token, topics: [TRANSFER_TOPIC] },
		add: (logs: Log[]) => {
			for (const { topics } of logs) if (topics[2]) who.add(`0x${topics[2].slice(26)}`)
		},
		changed,
	})
	if (saved) index.covered = saved.covered
	const entry = { who, index }
	receivers.set(coin, entry)
	return entry
}

/** The coin's receivers so far; the rest are read in the background. */
async function receiversOf(coin: Coin): Promise<ReadonlySet<Hex>> {
	const saved = await (loaded ??= readData<Saved>(FILE))
	const entry = receivers.get(coin.index) ?? open(coin.index, coin.token, saved?.version === 1 ? saved.coins[coin.index] : undefined)
	void entry.index.keep()
	await soon(entry.index.follow())
	return entry.who
}

/** Waits for `work`, but not longer than an answer may take; it carries on. A failure leaves what was known before. */
const soon = (work: Promise<void>) => Promise.race([work.catch((err) => console.warn('runup holders:', err instanceof Error ? err.message : err)), Bun.sleep(WAIT_MS)])

/** Who holds the coin right now. Throws when the node doesn't answer. */
export async function readCoinHolders(coin: Coin): Promise<CoinHolders> {
	await soon(followTrades())
	const asked = new Set([...coin.own, coin.token, coin.market, ...tradesOf(coin.market).flatMap((t) => [t.trader, t.recipient])].map((a) => a.toLowerCase() as Hex))
	const [supply, ...amounts] = await balances(coin.token, [...asked], true)
	const owners = [...asked].map((address, i) => ({ address, amount: amounts[i]! }))
	let missing = supply! - owners.reduce((sum, o) => sum + o.amount, 0n)
	if (matters(missing, supply!) && tradesComplete()) {
		const more = [...(await receiversOf(coin))].filter((a) => !asked.has(a))
		const theirs = await balances(coin.token, more)
		more.forEach((address, i) => {
			owners.push({ address, amount: theirs[i]! })
			missing -= theirs[i]!
		})
	}
	return {
		owners: owners.filter((o) => o.amount > 0n).sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0)),
		supply: supply!,
		// Trades between two reads can leave it a little off, below zero too.
		missing: matters(missing, supply!) ? missing : 0n,
	}
}

/** What each address has of the token; with `supply`, the total supply before them. */
async function balances(token: Hex, addresses: Hex[], supply = false): Promise<bigint[]> {
	const calls = addresses.map((a) => ({ to: token, abi: erc20Abi, functionName: 'balanceOf', args: [a] as const }))
	const out = await readMany([...(supply ? [{ to: token, abi: erc20Abi, functionName: 'totalSupply' }] : []), ...calls], { perMulticall: CALLS, strict: true })
	return out.map((v) => {
		if (typeof v !== 'bigint') throw new UpstreamError('A balance could not be read from the EVM RPC')
		return v
	})
}
