// runup.fun coins, read from the chain only (runup.fun itself is never called: no CORS, and its firewall bans crawlers).
//   Static facts (token, market, creator, name, symbol, metadata, perp thesis) never change: kept in memory for good and
//   persisted to apps/api/.data/memes-runup.json, so a restart doesn't rescan. A scan reads the factory's count() and
//   launches(i), newest first, 50 coins per step.
//   Dynamic market state (phase, price, curve progress, fee…) is read for every coin in a background sweep every 10 min,
//   and again for the coins a request shows when it is older than 20 s.
//   Trades (a coin's history, candles, the last 24 h) and launch times come from this server's own index of the markets'
//   logs (runup-trades.ts), holders from who traded or got a coin (runup-holders.ts).
import { getAddress, parseAbi, type Abi } from 'viem'
import { cached } from '../cache'
import { lcd, UpstreamError } from '../http'
import { readData, writeData } from '../store'
import { MAX, text } from '../text'
import { getPrices } from '../tokens/prices'
import type { Token } from '../../types'
import { heldOf } from '../evm-holdings'
import { buildCandles } from './candles'
import { RUNUP_FACTORY, TOKEN_DECIMALS, USDC, USDC_DENOM } from './constants'
import { fromBase, pct, ratio, unitPrice } from './num'
import { readMany, type Call } from './rpc'
import { httpsUrl, links } from './meta'
import { readCoinHolders, type CoinHolders } from './runup-holders'
import { followTrades, keepTrades, lastDayComplete, launchOf, tradesComplete, tradesOf, tradesSince, type Trade } from './runup-trades'
import { holderOf, SPARK_POINTS } from './sprout-map'
import type { CandleInterval, CurveVenue, Hex, ListPage, ListPhase, ListSort, MemeCandle, MemeHolders, MemeHolding, MemeLaunch, MemeLaunchDetail, MemeTrade } from './types'

/** In DATA_DIR (lib/store.ts), shared by every API process that uses the same directory. */
const FILE = 'memes-runup.json'
/** Coins per scan step: the newest step is small (a cold start answers with it), later ones bigger. */
const FIRST_CHUNK = 50
const CHUNK = 200
const DYN_TTL_MS = 20_000
const SWEEP_EVERY_MS = 10 * 60_000
const DAY_S = 86_400
/** How long an answer waits for the newest trades, and a coin's page for the number of its holders. */
const WAIT_MS = 3_000
const HOLDERS_TTL_MS = 60_000

const factoryAbi = parseAbi([
	'function count() view returns (uint256)',
	'function launches(uint256) view returns (address token, address market, address vault, address schedule, address adapter, address creator, bytes32 marketId, bool shortThesis, uint8 leverage, uint8 profile, uint8 preset)',
])
const tokenAbi = parseAbi(['function name() view returns (string)', 'function symbol() view returns (string)', 'function metadataURI() view returns (string)'])
const marketAbi = parseAbi([
	'function phase() view returns (uint8)',
	'function price() view returns (uint256)',
	'function realQuote() view returns (uint256)',
	'function graduationQuote() view returns (uint256)',
	'function tradeFeeBps() view returns (uint256)',
	'function active() view returns (bool)',
	'function maintenance() view returns (bool)',
	'function totalVolume() view returns (uint256)',
])

/** A coin's facts that never change. */
type Coin = {
	index: number
	token: Hex
	market: Hex
	vault: Hex
	creator: Hex
	marketId: Hex
	short: boolean
	leverage: number
	profile: number
	name: string
	symbol: string
	image?: string
	description?: string
	links?: MemeLaunch['links']
}

type Dyn = {
	phase: number
	price: bigint
	realQuote: bigint
	graduationQuote: bigint
	tradeFeeBps: number
	active?: boolean
	maintenance?: boolean
	totalVolume?: bigint
	/** When read (ms); `full` once active/maintenance/totalVolume are in. */
	at: number
	full: boolean
}

const coins = new Map<number, Coin>()
const byToken = new Map<string, number>()
const byMarket = new Map<string, number>()
/** Derivative market id → ticker ("INJ/USDC PERP"). */
const perps = new Map<string, string>()
const dyn = new Map<number, Dyn>()

const err = (e: unknown) => (e instanceof Error ? e.message : String(e))

function addCoin(c: Coin) {
	coins.set(c.index, c)
	byToken.set(c.token.toLowerCase(), c.index)
	byMarket.set(c.market.toLowerCase(), c.index)
}

// ------------------------------------------------------------------ persistence

type Saved = { version: number; coins: Coin[]; perps: Record<string, string> }

let persistTimer: ReturnType<typeof setTimeout> | undefined

const isCoin = (c: unknown): c is Coin => {
	const x = c as Partial<Coin> | null
	return !!x && Number.isInteger(x.index) && typeof x.token === 'string' && typeof x.market === 'string' && typeof x.symbol === 'string' && typeof x.name === 'string'
}

/** Adds what a saved file knows and we don't (coins, names a failed read left as '?', tickers). */
function absorb(saved: Saved | undefined) {
	if (saved?.version !== 1 || !Array.isArray(saved.coins)) return
	for (const c of saved.coins) {
		if (!isCoin(c)) continue
		const mine = coins.get(c.index)
		if (!mine) {
			addCoin(c)
			continue
		}
		if (mine.symbol === '?' && c.symbol !== '?') mine.symbol = c.symbol
		if (mine.name === 'Unnamed' && c.name !== 'Unnamed') mine.name = c.name
	}
	for (const [id, ticker] of Object.entries(saved.perps ?? {})) if (!perps.has(id) && typeof ticker === 'string') perps.set(id, ticker)
}

/**
 * Saves the coins (debounced). The file on disk is merged in first: several API processes may share it (dev servers
 * on one checkout), and none should drop what another has found.
 */
function persistSoon() {
	if (persistTimer) return
	persistTimer = setTimeout(async () => {
		persistTimer = undefined
		// Another process may have saved since: its findings are merged in, then the whole set is written (through a temp
		// file and a rename, so a reader never sees half a file).
		absorb(await readData<Saved>(FILE))
		await writeData(FILE, { version: 1, coins: [...coins.values()].sort((a, b) => a.index - b.index), perps: Object.fromEntries(perps) } satisfies Saved)
	}, 2_000)
}

let persisted: Promise<void> | undefined

/** Reads the saved coins once per process; every reader waits for it before deciding to scan. */
function loadPersisted(): Promise<void> {
	// A missing or unreadable file (first start) leaves nothing to absorb: the scan rebuilds it.
	persisted ??= readData<Saved>(FILE).then(absorb)
	return persisted
}

// ------------------------------------------------------------------ static scan

const factoryCount = () =>
	cached('memes:runup:count', DYN_TTL_MS, async () => {
		const [n] = await readMany([{ to: RUNUP_FACTORY, abi: factoryAbi, functionName: 'count' }])
		if (n === undefined) throw new UpstreamError('runup factory count() failed')
		return Number(n as bigint)
	})

/** runup's metadataURI: a JSON string ({"avatar","image","description",…}), a data: URI or a URL. */
function parseMeta(uri: string | undefined): Pick<Coin, 'image' | 'description' | 'links'> {
	if (typeof uri !== 'string' || uri.length > 200_000) return {}
	let parsed: unknown
	try {
		if (uri.startsWith('{')) parsed = JSON.parse(uri)
		else if (uri.startsWith('data:application/json;base64,')) parsed = JSON.parse(Buffer.from(uri.slice(29), 'base64').toString('utf8'))
		else parsed = { image: uri }
	} catch {
		return {}
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
	const m = parsed as Record<string, unknown>
	const out: Pick<Coin, 'image' | 'description' | 'links'> = {}
	const image = httpsUrl(m.image)
	if (image) out.image = image
	const description = text(m.description, MAX.description, { multiline: true })
	if (description) out.description = description
	const l = links(m)
	if (l) out.links = l
	return out
}

/**
 * A coin's text and URLs as shown: cleaned again on the way out, since the saved file may hold coins read before these
 * rules (plain http images, unbounded names). Images on runup.fun itself are left out: the app never calls runup.fun,
 * not even from a browser <img>.
 */
function view(c: Coin) {
	const symbol = text(c.symbol, MAX.symbol) ?? '?'
	const image = httpsUrl(c.image)
	return {
		symbol,
		name: text(c.name, MAX.name) ?? symbol,
		image: image && !/^https:\/\/([\w-]+\.)*runup\.fun(\/|:|$)/i.test(image) ? image : undefined,
		description: text(c.description, MAX.description, { multiline: true }),
		links: c.links ? links(c.links) : undefined,
	}
}

/** Reads launches(i), then name/symbol/metadataURI and the market state (in parallel), for these indices; adds the coins. */
async function scanChunk(indices: number[], background: boolean) {
	const raw = (await readMany(
		indices.map((i) => ({ to: RUNUP_FACTORY, abi: factoryAbi, functionName: 'launches', args: [BigInt(i)] })),
		{ background },
	)) as (readonly [Hex, Hex, Hex, Hex, Hex, Hex, Hex, boolean, number, number, number] | undefined)[]
	const found = indices.map((index, k) => ({ index, l: raw[k] })).filter((x) => x.l)
	const calls: Call[] = found.flatMap(({ l }) => (['name', 'symbol', 'metadataURI'] as const).map((fn) => ({ to: l![0], abi: tokenAbi as Abi, functionName: fn })))
	const [strings] = await Promise.all([
		readMany(calls, { background }) as Promise<(string | undefined)[]>,
		readDyn(found.map(({ index, l }) => ({ index, market: getAddress(l![1]) })), false, background).catch(() => {}),
		readPerps(found.map(({ l }) => l![6])),
	])
	found.forEach(({ index, l }, k) => {
		const [token, market, vault, , , creator, marketId, short, leverage, profile] = l!
		const [name, symbol, meta] = strings.slice(k * 3, k * 3 + 3)
		addCoin({
			index,
			token: getAddress(token),
			market: getAddress(market),
			vault: getAddress(vault),
			creator: getAddress(creator),
			marketId,
			short,
			leverage: Number(leverage),
			profile: Number(profile),
			name: text(name, MAX.name) ?? text(symbol, MAX.symbol) ?? 'Unnamed',
			symbol: text(symbol, MAX.symbol) ?? '?',
			...parseMeta(meta),
		})
	})
	persistSoon()
}

/** Placeholders a failed name()/symbol() read leaves; such coins are read again (repairNames). */
const unread = (c: Coin) => c.symbol === '?' || c.name === 'Unnamed'

/**
 * Reads name/symbol/metadataURI again for coins whose first read failed (an RPC hiccup mid-scan): static facts are
 * otherwise never re-read, and a '?' would be saved for good.
 */
async function repairNames() {
	const list = [...coins.values()].filter(unread)
	if (!list.length) return
	const strings = (await readMany(
		list.flatMap((c) => (['name', 'symbol', 'metadataURI'] as const).map((fn) => ({ to: c.token, abi: tokenAbi as Abi, functionName: fn }))),
		{ background: true },
	)) as (string | undefined)[]
	let fixed = 0
	list.forEach((c, k) => {
		const [name, symbol, meta] = strings.slice(k * 3, k * 3 + 3)
		const sym = text(symbol, MAX.symbol)
		if (sym && c.symbol === '?') {
			c.symbol = sym
			fixed++
		}
		const nm = text(name, MAX.name)
		if (nm && c.name === 'Unnamed') {
			c.name = nm
			fixed++
		}
		if (meta !== undefined && !c.image && !c.description && !c.links) Object.assign(c, parseMeta(meta))
	})
	if (fixed) persistSoon()
}

/** Tickers of derivative markets not known yet (LCD, kept for good). */
async function readPerps(ids: Hex[]) {
	const missing = [...new Set(ids)].filter((id) => !perps.has(id))
	await Promise.all(
		missing.map(async (id) => {
			try {
				const res = await lcd<{ market?: { market?: { ticker?: string } } }>(`/injective/exchange/v2/derivative/markets/${id}`, 10_000)
				if (res.market?.market?.ticker) perps.set(id, res.market.market.ticker)
			} catch {
				// Retried on the next scan.
			}
		}),
	)
}

let scanning: Promise<void> | undefined
let scanComplete = false
/** When every coin's market state was last read (ms). */
let lastSweep = 0
/** Resolves once the newest coins are in (the first chunk of a scan). */
let firstChunk: Promise<void> | undefined

/** Adds every coin the factory has that isn't known yet, newest first. Shared by concurrent callers. */
function scan(): Promise<void> {
	if (scanning) return scanning
	let done: () => void = () => {}
	firstChunk = new Promise<void>((r) => (done = r))
	scanning = (async () => {
		try {
			const n = await factoryCount()
			const missing: number[] = []
			for (let i = n - 1; i >= 0; i--) if (!coins.has(i)) missing.push(i)
			// Perp tickers missed on an earlier run (LCD hiccup).
			await readPerps([...coins.values()].map((c) => c.marketId))
			for (let k = 0; k < missing.length; ) {
				// The newest coins first and in the foreground: a cold start answers with them while the rest fills in.
				const size = k === 0 ? FIRST_CHUNK : CHUNK
				await scanChunk(missing.slice(k, k + size), k > 0)
				if (k === 0) done()
				k += size
			}
			scanComplete = coins.size >= n
			// A scan of every coin has just read their market state too.
			if (missing.length && missing.length >= coins.size) lastSweep = Date.now()
		} catch (e) {
			console.warn('memes: runup scan failed:', err(e))
		} finally {
			done()
			scanning = undefined
		}
	})()
	return scanning
}

/** Starts a scan when the factory has coins we don't know yet. */
async function checkNewCoins() {
	const n = await factoryCount().catch(() => coins.size)
	if (n > coins.size && !scanning) void scan()
	else if (n <= coins.size) scanComplete = true
}

/** Coins known so far; on a cold start, waits for the newest ones. */
async function knownCoins(): Promise<Coin[]> {
	await loadPersisted()
	void checkNewCoins()
	if (!coins.size) {
		void scan()
		await (firstChunk ?? scanning)
		if (!coins.size) await scanning
	}
	return [...coins.values()]
}

/** A coin by index; scans when it should exist but isn't known yet. */
async function coinAt(index: number): Promise<Coin | undefined> {
	await loadPersisted()
	if (coins.has(index)) return coins.get(index)
	const n = await factoryCount()
	if (index >= n) return undefined
	await scanChunk([index], false)
	return coins.get(index)
}

// ------------------------------------------------------------------ dynamic state

const BASIC = ['phase', 'price', 'realQuote', 'graduationQuote', 'tradeFeeBps'] as const
const FULL = [...BASIC, 'active', 'maintenance', 'totalVolume'] as const

type Target = { index: number; market: Hex }
const targetsOf = (indices: number[]) => indices.map((i) => coins.get(i)).filter((c): c is Coin => !!c)

/** Reads market state for these coins (basic fields, or all with `full`). */
async function readDyn(list: Target[], full: boolean, background: boolean) {
	const fields = full ? FULL : BASIC
	const out = await readMany(
		list.flatMap((c) => fields.map((fn) => ({ to: c.market, abi: marketAbi as Abi, functionName: fn }))),
		{ background },
	)
	const now = Date.now()
	list.forEach((c, k) => {
		const v = out.slice(k * fields.length, (k + 1) * fields.length)
		if (v.slice(0, BASIC.length).some((x) => x === undefined)) return
		const d: Dyn = { phase: Number(v[0]), price: v[1] as bigint, realQuote: v[2] as bigint, graduationQuote: v[3] as bigint, tradeFeeBps: Number(v[4]), at: now, full }
		if (full) Object.assign(d, { active: v[5] as boolean | undefined, maintenance: v[6] as boolean | undefined, totalVolume: v[7] as bigint | undefined })
		else {
			// Keep the full fields of an earlier full read: they change rarely.
			const old = dyn.get(c.index)
			if (old?.full) Object.assign(d, { active: old.active, maintenance: old.maintenance, totalVolume: old.totalVolume, full: true })
		}
		dyn.set(c.index, d)
	})
}

const refreshing = new Set<number>()

/** Market state for coins a request shows: waits for coins never read; refreshes ones older than 20 s in the background. */
async function ensureDyn(indices: number[], full = false) {
	const missing = indices.filter((i) => !dyn.has(i) || (full && !dyn.get(i)!.full))
	const stale = indices.filter((i) => !missing.includes(i) && Date.now() - dyn.get(i)!.at > DYN_TTL_MS && !refreshing.has(i))
	if (stale.length) {
		for (const i of stale) refreshing.add(i)
		void readDyn(targetsOf(stale), full, false)
			.catch(() => {})
			.finally(() => stale.forEach((i) => refreshing.delete(i)))
	}
	if (missing.length) await readDyn(targetsOf(missing), full, false).catch((e) => console.warn('memes: runup market reads:', err(e)))
}

let sweeping = false

/** Reads every coin's market state in the background (newest first), at most every 10 min. */
async function sweep() {
	if (sweeping || Date.now() - lastSweep < SWEEP_EVERY_MS) return
	sweeping = true
	lastSweep = Date.now()
	try {
		await repairNames()
		const all = [...coins.keys()].sort((a, b) => b - a)
		for (let k = 0; k < all.length; k += CHUNK) await readDyn(targetsOf(all.slice(k, k + CHUNK)), false, true)
	} catch (e) {
		console.warn('memes: runup sweep:', err(e))
		lastSweep = Date.now() - SWEEP_EVERY_MS + 60_000 // try again in a minute
	} finally {
		sweeping = false
	}
}

// ------------------------------------------------------------------ trades

/** Brings the trades up to now, waiting a moment at most; when that fails, the ones known by then have to do. */
const upToDate = () => within(WAIT_MS, followTrades())

/** What a market did in the last 24 h: its volume (USDC, base units), its last trade (unix s), its price's change and line. */
type Day = { volume: bigint; last: number; change?: number; spark: number[] }
const day = { at: 0, markets: new Map<string, Day>() }

/** Every market that traded in the last 24 h, lower-case; worked out again at most every 5 s. */
function today(): Map<string, Day> {
	if (Date.now() - day.at < 5_000) return day.markets
	const now = Math.floor(Date.now() / 1000)
	const start = now - DAY_S
	day.at = Date.now()
	day.markets = new Map(
		[...tradesSince(start)].map(([market, recent]) => {
			const known = tradesOf(market as Hex)
			const before = known[known.length - recent.length - 1]
			const prices = recent.map((t) => ({ time: t.time, price: Number(tradePrice(t)) }))
			const from = before && Number(tradePrice(before))
			return [market, { volume: recent.reduce((sum, t) => sum + t.quote, 0n), last: recent.at(-1)!.time, change: from ? prices.at(-1)!.price / from - 1 : undefined, spark: line(prices, from, start, now) }]
		}),
	)
	return day.markets
}

/** A price's course from `start` to `now` in evenly spaced points: at each, what it last traded at (from the first price known). */
export function line(prices: { time: number; price: number }[], before: number | undefined, start: number, now: number): number[] {
	const points: number[] = []
	let price = before
	let k = 0
	for (let i = 1; i <= SPARK_POINTS; i++) {
		const until = start + ((now - start) * i) / SPARK_POINTS
		while (k < prices.length && prices[k]!.time <= until) price = prices[k++]!.price
		if (price !== undefined) points.push(price)
	}
	return points
}

/** Follows the trades and reads the market state again of the coins that traded since it was read. */
const refreshRecent = () =>
	cached('memes:runup:recent', DYN_TTL_MS, async () => {
		await followTrades()
		const moved = [...today()].flatMap(([market, d]) => {
			const index = byMarket.get(market)
			// A node may answer from a few blocks back: half a minute more, to be sure.
			return index !== undefined && d.last * 1000 > (dyn.get(index)?.at ?? 0) - 30_000 ? [index] : []
		})
		if (moved.length) void readDyn(targetsOf(moved), false, true).catch(() => {})
		return true
	})

/** A trade's price excluding the fee (fee is in USDC: added to buys' quoteAmount, taken from sells'). */
function tradePrice(t: Trade): string {
	const quote = t.buy ? t.quote - t.fee : t.quote + t.fee
	return t.tokens > 0n ? unitPrice(quote, 6, t.tokens, TOKEN_DECIMALS) : '0'
}

// ------------------------------------------------------------------ MemeLaunch

/** USDC's USD price from the app's price feed; 1 when it isn't ready within 1.5 s (a cold start) or fails. */
const usdcUsd = () =>
	Promise.race([getPrices().then((p) => p[USDC_DENOM] ?? 1), new Promise<number>((r) => setTimeout(() => r(1), 1_500))]).catch(() => 1)

function toLaunch(c: Coin, d: Dyn | undefined, usd: number): MemeLaunch {
	const phase = d === undefined ? 'other' : d.phase === 0 ? 'presale' : d.phase === 1 ? 'curve' : d.phase === 2 ? 'graduated' : 'other'
	const price = d ? fromBase(d.price, 18) : '0'
	const v = view(c)
	const launch: MemeLaunch = {
		id: `runup:${c.index}`,
		launchpad: 'runup',
		token: c.token,
		denom: `erc20:${c.token}`,
		symbol: v.symbol,
		name: v.name,
		creator: c.creator,
		quote: { denom: USDC_DENOM, symbol: 'USDC', decimals: 6 },
		price,
		progressPct: d?.phase === 2 ? 100 : d?.phase === 1 && d.graduationQuote > 0n ? pct(Number(ratio(d.realQuote * 100n, d.graduationQuote, 6))) : 0,
		phase,
		tradeFeeBps: d?.tradeFeeBps ?? 0,
		siteUrl: `https://runup.fun/coin/${c.market}`,
	}
	const launched = launchOf(c.index)
	if (launched) launch.createdAt = new Date(launched.time * 1000).toISOString()
	if (v.image) launch.image = v.image
	if (v.description) launch.description = v.description
	if (v.links) launch.links = v.links
	if (d) {
		launch.priceUsd = Number(price) * usd
		launch.mcapUsd = launch.priceUsd * 1e9
	}
	if (d?.phase === 2) launch.graduatedTo = 'in-place'
	if (lastDayComplete()) {
		const traded = today().get(c.market.toLowerCase())
		launch.volume24hUsd = traded ? Number(fromBase(traded.volume, 6)) * usd : 0
		if (traded) {
			launch.lastTradeAt = new Date(traded.last * 1000).toISOString()
			if (traded.change !== undefined) launch.change24h = traded.change
			launch.spark = traded.spark
		}
	}
	const ticker = perps.get(c.marketId)
	if (ticker) launch.perp = { ticker, side: c.short ? 'short' : 'long', leverage: c.leverage }
	return launch
}

// ------------------------------------------------------------------ public API

/** Starts loading at server start: the trades, the saved coins, then the scan and the market sweep, in the background. */
export function warmRunup() {
	void keepTrades()
	void (async () => {
		await loadPersisted()
		await scan()
		await repairNames().catch((e) => console.warn('memes: runup names:', err(e)))
		await refreshRecent().catch((e) => console.warn('memes: runup 24 h trades:', err(e)))
		await sweep()
	})()
}

export async function runupList(sort: ListSort, q: string, offset: number, limit: number, phase?: ListPhase): Promise<ListPage> {
	let list = await knownCoins()
	void refreshRecent().catch(() => {})
	void sweep()
	const query = q.trim().toLowerCase()
	if (query) list = list.filter((c) => c.symbol.toLowerCase().includes(query) || c.name.toLowerCase().includes(query) || c.token.toLowerCase() === query || c.market.toLowerCase() === query)
	const byIndex = (a: Coin, b: Coin) => b.index - a.index
	if (phase === 'graduated') list = list.filter((c) => dyn.get(c.index)?.phase === 2)
	if (sort === 'newest') list.sort(byIndex)
	else if (sort === 'volume') {
		const traded = today()
		const vol = (c: Coin) => traded.get(c.market.toLowerCase())?.volume ?? 0n
		list.sort((a, b) => (vol(b) > vol(a) ? 1 : vol(b) < vol(a) ? -1 : byIndex(a, b)))
	} else if (sort === 'mcap') {
		const p = (c: Coin) => dyn.get(c.index)?.price ?? 0n
		list.sort((a, b) => (p(b) > p(a) ? 1 : p(b) < p(a) ? -1 : byIndex(a, b)))
	} else {
		// Still on the curve, closest to graduating first.
		const progress = (c: Coin) => {
			const d = dyn.get(c.index)!
			return d.graduationQuote > 0n ? Number((d.realQuote * 1_000_000n) / d.graduationQuote) : 0
		}
		list = list.filter((c) => dyn.get(c.index)?.phase === 1)
		list.sort((a, b) => progress(b) - progress(a) || byIndex(a, b))
	}
	const page = list.slice(offset, offset + limit)
	const [usd] = await Promise.all([usdcUsd(), ensureDyn(page.map((c) => c.index))])
	return { items: page.map((c) => toLaunch(c, dyn.get(c.index), usd)), total: list.length }
}

export const parseRunupId = (id: string) => (/^runup:\d{1,7}$/.test(id) ? Number(id.slice(6)) : undefined)

export async function runupLaunch(id: string): Promise<MemeLaunchDetail | undefined> {
	const index = parseRunupId(id)
	if (index === undefined) return undefined
	const coin = await coinAt(index)
	if (!coin) return undefined
	void refreshRecent().catch(() => {})
	// The number of its holders is left out rather than waited for: it's there at the next refresh.
	const [usd, holders] = await Promise.all([usdcUsd(), within(WAIT_MS, holdersOf(coin)), ensureDyn([index], true), upToDate()])
	const d = dyn.get(index)
	const detail: MemeLaunchDetail = { ...toLaunch(coin, d, usd), contract: coin.market }
	if (holders && !holders.missing) detail.holders = holders.owners.filter((o) => !same(o.address, coin.market)).length
	if (d?.phase === 1) detail.raised = { current: fromBase(d.realQuote, 6), target: fromBase(d.graduationQuote, 6) }
	const trades = tradesOf(coin.market)
	// While the index is being filled, a coin without trades may just be one nobody got to yet.
	if (!trades.length && !tradesComplete()) return detail
	detail.trades = trades
		.slice(-50)
		.reverse()
		.map((t): MemeTrade => ({ time: t.time, side: t.buy ? 'buy' : 'sell', trader: t.trader, tokenAmount: fromBase(t.tokens, TOKEN_DECIMALS), quoteAmount: fromBase(t.quote, 6), txHash: t.tx }))
	// Nothing traded in 24 h: the price stands where it stood.
	if (trades.length && detail.change24h === undefined && !today().has(coin.market.toLowerCase())) detail.change24h = 0
	return detail
}

const same = (a: Hex, b: Hex) => a.toLowerCase() === b.toLowerCase()

/** Who holds a coin, at most a minute old. */
const holdersOf = (coin: Coin) => cached<CoinHolders>(`memes:runup:holders:${coin.index}`, HOLDERS_TTL_MS, () => readCoinHolders({ index: coin.index, token: coin.token, market: coin.market, own: [coin.creator, coin.vault] }))

/** A coin's 50 biggest holders: its market is its curve, or its pool once graduated. Undefined for an unknown coin. */
export async function runupHolders(id: string): Promise<MemeHolders | undefined> {
	const index = parseRunupId(id)
	if (index === undefined) return undefined
	const coin = await coinAt(index)
	if (!coin) return undefined
	const [{ owners, supply, missing }] = await Promise.all([holdersOf(coin), ensureDyn([index])])
	const kind = dyn.get(index)?.phase === 2 ? 'vault' : 'launchpad'
	const holders = owners.slice(0, 50).map((o) => holderOf({ address: o.address, balance: String(o.amount), kind: same(o.address, coin.market) ? kind : null }, coin.creator, supply))
	return { holders, ...(missing > 0n && { missing: Number(ratio(missing, supply, 8)) }) }
}

/** Who holds the runup coin at this ERC-20; undefined when it isn't one. */
export async function runupOwners(token: Hex): Promise<CoinHolders | undefined> {
	await knownCoins()
	const coin = coins.get(byToken.get(token.toLowerCase()) ?? -1)
	return coin && holdersOf(coin)
}

/** `p`'s value, or undefined when it fails or takes longer than `ms` (it carries on in the background). */
function within<T>(ms: number, p: Promise<T>): Promise<T | undefined> {
	return Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(r, ms))])
}

export async function runupCandles(id: string, interval: CandleInterval, limit: number): Promise<MemeCandle[] | undefined> {
	const index = parseRunupId(id)
	if (index === undefined) return undefined
	const coin = await coinAt(index)
	if (!coin) return undefined
	await upToDate()
	return buildCandles(
		tradesOf(coin.market).map((t) => ({ time: t.time, price: tradePrice(t), volume: t.quote })),
		interval,
		limit,
		6,
	)
}

export async function runupVenue(token: Hex): Promise<CurveVenue | undefined> {
	let index = byToken.get(token.toLowerCase())
	if (index === undefined && !scanComplete) {
		await knownCoins()
		await scanning
		index = byToken.get(token.toLowerCase())
	}
	if (index === undefined) return undefined
	const coin = coins.get(index)!
	await ensureDyn([index], true)
	const d = dyn.get(index)
	if (!d) throw new UpstreamError('Could not read the runup market. Try again.')
	return {
		launchpad: 'runup',
		token: coin.token,
		quoteDenom: USDC_DENOM,
		// Founding sale (phase 0): no trading yet. Graduated coins (phase 2) keep trading on the same market, now a pool.
		tradable: (d.phase === 1 || d.phase === 2) && d.maintenance !== true,
		...(d.phase === 2 ? { graduatedTo: 'in-place' } : {}),
		tradeFeeBps: d.tradeFeeBps,
		launchId: `runup:${index}`,
		contract: coin.market,
		quoteToken: USDC,
		quoteDecimals: 6,
		quoteSymbol: 'USDC',
		nativeQuote: false,
	}
}

export async function runupHoldings(owner: Hex): Promise<MemeHolding[]> {
	const [known] = await Promise.all([knownCoins(), upToDate()])
	// A coin on its curve that never traded is all still there: most of them are.
	const spread = tradesComplete() ? known.filter((c) => tradesOf(c.market).length || dyn.get(c.index)?.phase !== 1) : known
	const balances = await heldOf(owner, spread.map((c) => c.token))
	const held = [...balances].map(([token, amount]) => ({ coin: coins.get(byToken.get(token)!)!, amount }))
	if (!held.length) return []
	const [usd] = await Promise.all([usdcUsd(), ensureDyn(held.map((h) => h.coin.index))])
	return held.map(({ coin, amount }) => {
		const d = dyn.get(coin.index)
		const h: MemeHolding = { launchId: `runup:${coin.index}`, launchpad: 'runup', token: coin.token, denom: `erc20:${coin.token}`, symbol: coin.symbol, name: coin.name, amount: amount.toString() }
		const v = view(coin)
		Object.assign(h, { symbol: v.symbol, name: v.name })
		if (v.image) h.image = v.image
		if (d) h.valueUsd = Number(fromBase((amount * d.price) / 10n ** 18n, 18)) * usd
		return h
	})
}

/**
 * Every runup coin as a registry token (swap picker), newest first. No price: see runupPrices().
 * Never-traded coins (≈980 of 1,081 in Dec 2026) are kept too: the trade panel's amount field shows the registry's
 * symbol and logo, so a coin left out would show its address and a letter there.
 */
export async function runupTokens(): Promise<Token[]> {
	await knownCoins()
	// The registry keeps what it gets for minutes: on a cold start it waits for all of them, not only for the newest.
	await scanning
	return [...coins.values()]
		.sort((a, b) => b.index - a.index)
		.map((c) => {
			const v = view(c)
			const t: Token = { denom: `erc20:${c.token}`, symbol: v.symbol, name: v.name, decimals: TOKEN_DECIMALS, kind: 'evm', erc20: c.token, verified: false, sources: ['runup'], launchpad: 'runup' }
			if (v.image) t.logo = v.image
			return t
		})
}

/** Each coin's price in USDC (decimal string) from the last market read; coins not read yet are left out. */
export async function runupPrices(): Promise<{ denom: string; price: string; quoteDenom: string }[]> {
	await loadPersisted()
	const out: { denom: string; price: string; quoteDenom: string }[] = []
	for (const [index, d] of dyn) {
		const c = coins.get(index)
		if (c && d.price > 0n) out.push({ denom: `erc20:${c.token}`, price: fromBase(d.price, 18), quoteDenom: USDC_DENOM })
	}
	return out
}
