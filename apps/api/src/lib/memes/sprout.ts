// sprout.fun: its API (api.trysprout.fun, server-side only as their policy asks) mapped to MemeLaunch, plus an on-chain
// fallback (LaunchpadCore.getLaunchByToken) to find a token's launch when the API index doesn't have it.
// Graduated launches are priced from their pool (Choice v2 on EVM, or a legacy Choice CLMM on CosmWasm): sprout's own
// price for them is the curve's last price, frozen at graduation.
import { decodeFunctionResult, encodeFunctionData, getAddress, parseAbi } from 'viem'
import type { Token } from '../../types'
import { cached } from '../cache'
import { getJson, UpstreamError, wasmQuery } from '../http'
import { MAX, text } from '../text'
import { erc20TokenPairs } from '../tokens/chain'
import { SPROUT_API, SPROUT_CORES, SPROUT_QUOTES, TOKEN_DECIMALS } from './constants'
import { httpsUrl, links } from './meta'
import { fromBase, num, pct, ratio, unitPrice } from './num'
import { readMany, rpcMany } from './rpc'
import { cardFields, holderOf, recentTradeOf, tradeOf, type ApiHolder, type ApiTrade, type Card } from './sprout-map'
import type { CandleInterval, CurveVenue, Hex, ListPage, ListPhase, ListSort, MemeCandle, MemeHolder, MemeHolding, MemeLaunch, MemeLaunchDetail, MemeRecentTrade } from './types'

/** A launch row as the sprout API returns it (the fields used here). */
type Row = {
	id: string
	core: string
	onchainId: string
	creator: string
	token: string
	quoteAsset: number
	metadataURI: string | null
	metadataOverride: Record<string, string> | null
	createdAt: string
	/** ISO time of its last curve trade. */
	lastTradedAt?: string | null
	state: number
	realPair: string
	tokensSold: string
	bankDenom: string
	tradeFeeBps: number
	graduationPairTarget: string | null
	virtualPair: string | null
	virtualToken: string | null
	totalSupply: string | null
	pairDecimals: number | null
	graduationVenue: string | null
	graduatedPoolDenom: string | null
	/** Legacy graduations: the Choice CLMM pool (inj1…). */
	graduatedPoolAddress: string | null
	/** choice_v2 graduations: the Choice EVM pool id. */
	v2PoolId: string | null
	volume24hUsd: number | null
	holderCount: string | null
	hidden: boolean
	/** sprout's moderation: a fake coin (with a reason), a copy of another token, or flagged. */
	fake: { reason?: string } | boolean | null
	impersonates: { symbol?: string; name?: string } | null
	flagged: boolean | null
}
type ApiCandle = { t: number; o: string; h: string; l: string; c: string; v: string }

const api = <T>(path: string) => getJson<T>(SPROUT_API + path, {}, 15_000)

// --- reference data ---

/** USD rate per quoteAsset (cached 60 s). */
const quoteRates = () =>
	cached('memes:sprout:rates', 60_000, async () => {
		const res = await api<{ items: { quoteAsset: number; rateUsd: string }[] }>('/quote-prices')
		return new Map(res.items.map((r) => [r.quoteAsset, Number(r.rateUsd)]))
	}).catch(() => new Map<number, number>())

/** ERC-20 address (lowercase) → bank denom, from the chain's erc20 token pairs (cached 1 h). */
const tokenPairs = () =>
	cached('memes:token-pairs', 60 * 60_000, async () => {
		const pairs = await erc20TokenPairs()
		return new Map([...pairs].map(([denom, erc20]) => [erc20.toLowerCase(), denom]))
	}, 24 * 60 * 60_000).catch(() => new Map<string, string>())

// --- metadata ---

/** The launch's metadata JSON (data: URI or inline), as an object of unknown fields; {} when missing or malformed. */
function decodeMeta(uri: string | null): Record<string, unknown> {
	if (typeof uri !== 'string' || uri.length > 200_000) return {}
	let parsed: unknown
	try {
		if (uri.startsWith('data:application/json;base64,')) parsed = JSON.parse(Buffer.from(uri.slice(29), 'base64').toString('utf8'))
		else if (uri.startsWith('data:application/json,')) parsed = JSON.parse(decodeURIComponent(uri.slice(22)))
		else if (uri.startsWith('{')) parsed = JSON.parse(uri)
	} catch {
		// Malformed metadata: the coin shows without it.
	}
	return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
}

/** Name, symbol, description, image and links from the metadata URI and sprout's moderation override. */
function metaOf(r: Row) {
	const override = r.metadataOverride && typeof r.metadataOverride === 'object' ? r.metadataOverride : {}
	const m: Record<string, unknown> = { ...decodeMeta(r.metadataURI), ...override }
	const symbol = text(m.symbol, MAX.symbol)
	return { symbol: symbol ?? '?', name: text(m.name, MAX.name) ?? symbol ?? 'Unnamed', description: text(m.description, MAX.description, { multiline: true }), image: httpsUrl(m.image), links: links(m) }
}

/** sprout's own warning about a launch, if any. */
function warningOf(r: Row): MemeLaunch['warning'] {
	if (r.fake) {
		const reason = typeof r.fake === 'object' ? text(r.fake.reason, 160) : undefined
		return { kind: 'fake', text: reason ? `sprout.fun marks this coin as fake: ${reason.replace(/\.$/, '')}.` : 'sprout.fun marks this coin as fake.' }
	}
	if (r.impersonates) {
		const symbol = text(r.impersonates.symbol, MAX.symbol)
		const name = text(r.impersonates.name, MAX.name)
		return { kind: 'copy', text: symbol ? `This coin copies ${symbol}${name && name !== symbol ? ` (${name})` : ''}: it is not that token.` : 'This coin copies another token.' }
	}
	if (r.flagged) return { kind: 'flagged', text: 'sprout.fun flags this coin.' }
}

// --- mapping ---

const launchIdOf = (r: Pick<Row, 'core' | 'onchainId'>) => `sprout:${r.core.toLowerCase()}:${r.onchainId}`
const quoteInfo = (q: number) => SPROUT_QUOTES[q] ?? { symbol: '?', token: undefined, native: false }

/** Curve spot price (quote per token): (virtualPair + realPair) / (virtualToken − tokensSold), decimals-normalised. */
function curvePrice(r: Row): string | undefined {
	if (!r.virtualPair || !r.virtualToken) return undefined
	const tokens = BigInt(r.virtualToken) - BigInt(r.tokensSold || '0')
	return tokens > 0n ? unitPrice(BigInt(r.virtualPair) + BigInt(r.realPair || '0'), r.pairDecimals ?? 18, tokens) : undefined
}

const CHOICE_EVM_API = 'https://evm-api.choice.exchange'
const Q192 = 2n ** 192n

/**
 * A pool's price as quote per coin (decimal string), from its sqrt price (X96, token1 per token0 in base units) and
 * which side the coin is. Choice's CLMM pools on CosmWasm use the same X96 encoding as its EVM pools (checked: shroom_157's
 * pool has tick −134700 and sqrt_price 9.4200e25 = 1.0001^(−134700/2) × 2^96).
 */
function sqrtPriceToPrice(sqrtPriceX96: string, coinIsToken0: boolean, quoteDecimals: number): string | undefined {
	const sq = BigInt(sqrtPriceX96)
	if (sq <= 0n) return undefined
	const p = sq * sq // token1 per token0 × 2^192
	return coinIsToken0 ? unitPrice(p, quoteDecimals, Q192) : unitPrice(Q192, quoteDecimals, p)
}

type ChoicePool = { pool: { currency0: string; currency1: string; sqrtPriceX96: string } }
type ClmmConfig = { token0: { native_token?: { denom: string } }; token1: { native_token?: { denom: string } } }

/** A graduated launch's price in its pool (cached 60 s); undefined when the pool can't be read. */
async function poolPrice(r: Row): Promise<string | undefined> {
	const decimals = r.pairDecimals ?? 18
	try {
		if (r.graduationVenue === 'choice_v2' && r.v2PoolId && /^0x[0-9a-f]{64}$/i.test(r.v2PoolId)) {
			const { pool } = await cached(`memes:sprout:pool:${r.v2PoolId}`, 60_000, () => getJson<ChoicePool>(`${CHOICE_EVM_API}/pools/${r.v2PoolId}`, {}, 10_000))
			const token = r.token.toLowerCase()
			if (pool.currency0.toLowerCase() !== token && pool.currency1.toLowerCase() !== token) return undefined
			return sqrtPriceToPrice(pool.sqrtPriceX96, pool.currency0.toLowerCase() === token, decimals)
		}
		const address = r.graduatedPoolAddress
		if (address && r.graduatedPoolDenom && /^inj1[02-9ac-hj-np-z]{38,58}$/.test(address)) {
			const [config, slot0] = await Promise.all([
				cached(`memes:sprout:clmm-config:${address}`, 24 * 3600_000, () => wasmQuery<ClmmConfig>(address, { get_config: {} }, 10_000)),
				cached(`memes:sprout:clmm-slot0:${address}`, 60_000, () => wasmQuery<{ sqrt_price: string }>(address, { get_slot0: {} }, 10_000)),
			])
			const [d0, d1] = [config.token0.native_token?.denom, config.token1.native_token?.denom]
			if (d0 !== r.graduatedPoolDenom && d1 !== r.graduatedPoolDenom) return undefined
			return sqrtPriceToPrice(slot0.sqrt_price, d0 === r.graduatedPoolDenom, decimals)
		}
	} catch {
		// No price beats a wrong one: the coin shows without a price until the pool answers.
	}
	return undefined
}

function phaseOf(state: number): MemeLaunch['phase'] {
	return state === 1 ? 'curve' : state === 4 ? 'graduated' : 'other'
}

/** The coin's bank denom: the erc20 token pair's denom (legacy launches' tokenfactory denom), else erc20:<EIP-55>. */
const denomOf = (r: Row, pairs: Map<string, string>) => pairs.get(r.token.toLowerCase()) ?? r.graduatedPoolDenom ?? `erc20:${getAddress(r.token)}`

/**
 * Quote per coin: the pool price once graduated (`pool`); on the curve, sprout's last price (a decimals-normalised 1e18
 * wad), else the curve formula. '0' when unknown.
 */
function priceOf(r: Row, card: Card | undefined, pool: string | undefined): string {
	if (r.state === 4) return pool ?? '0'
	return card?.last ? fromBase(BigInt(card.last), 18) : (curvePrice(r) ?? '0')
}

function toLaunch(r: Row, card: Card | undefined, rates: Map<number, number>, pairs: Map<string, string>, pool: string | undefined): MemeLaunch {
	const meta = metaOf(r)
	const token = getAddress(r.token)
	const decimals = r.pairDecimals ?? 18
	const price = priceOf(r, card, pool)
	const rate = rates.get(r.quoteAsset)
	const priceUsd = rate === undefined || price === '0' ? undefined : Number(price) * rate
	const supply = Number(fromBase(BigInt(r.totalSupply ?? 10n ** 27n), TOKEN_DECIMALS))
	const progress = r.state === 4 ? 100 : r.graduationPairTarget && BigInt(r.graduationPairTarget) > 0n ? pct(Number(ratio(BigInt(r.realPair || '0') * 100n, BigInt(r.graduationPairTarget), 6))) : 0
	const launch: MemeLaunch = {
		id: launchIdOf(r),
		launchpad: 'sprout',
		token,
		denom: denomOf(r, pairs),
		symbol: meta.symbol,
		name: meta.name,
		creator: getAddress(r.creator),
		createdAt: new Date(r.createdAt).toISOString(),
		quote: { denom: r.bankDenom, symbol: quoteInfo(r.quoteAsset).symbol, decimals },
		price,
		progressPct: progress,
		phase: phaseOf(r.state),
		tradeFeeBps: r.tradeFeeBps,
		siteUrl: `https://sprout.fun/${r.token.toLowerCase()}`,
	}
	if (meta.image) launch.image = meta.image
	if (meta.description) launch.description = meta.description
	if (meta.links) launch.links = meta.links
	const warning = warningOf(r)
	if (warning) launch.warning = warning
	if (priceUsd !== undefined && Number.isFinite(priceUsd)) {
		launch.priceUsd = priceUsd
		launch.mcapUsd = priceUsd * supply
	}
	if (r.state === 4) launch.graduatedTo = r.graduationVenue === 'choice_v2' ? 'choice' : 'choice-cosmwasm'
	if (r.volume24hUsd !== null) launch.volume24hUsd = r.volume24hUsd
	if (r.holderCount !== null) launch.holders = Number(r.holderCount)
	// Its last trade, its 24 h change and its sparkline cover curve trades only: a graduated coin trades in its pool now.
	if (r.state !== 4) {
		const lastTradeAt = r.lastTradedAt && Number.isFinite(Date.parse(r.lastTradedAt)) ? new Date(r.lastTradedAt).toISOString() : undefined
		if (lastTradeAt) launch.lastTradeAt = lastTradeAt
		Object.assign(launch, cardFields(card, lastTradeAt))
	}
	return launch
}

/**
 * Price cards (last trade price, 24 h change, recent closes) for API ids, cached `ttl` ms per set (60 s for lists, 10 s for
 * one coin's page). The API answers at most 50 ids a call. When it fails, coins go out without them.
 */
async function cards(ids: string[], ttl: number): Promise<Map<string, Card>> {
	const sorted = [...ids].sort()
	const chunks: string[][] = []
	for (let i = 0; i < sorted.length; i += 50) chunks.push(sorted.slice(i, i + 50))
	const pages = await Promise.all(
		chunks.map((chunk) => cached(`memes:sprout:cards:${ttl}:${chunk}`, ttl, () => api<{ items: Card[] }>(`/launches/cards?ids=${chunk}`)).catch(() => ({ items: [] as Card[] }))),
	)
	return new Map(pages.flatMap((p) => p.items.map((c): [string, Card] => [c.id, c])))
}

// Rows map one to one (the API leaves hidden launches out of its lists), so list offsets stay the API's.
// `cardTtl` is how fresh the price cards must be; without it, curve prices come from the curve formula alone (the same
// spot price, as of the row): no card requests for bulk reads of every launch.
async function toLaunches(rows: Row[], cardTtl?: number): Promise<MemeLaunch[]> {
	const [cardMap, rates, pairs, pools] = await Promise.all([
		cardTtl ? cards(rows.filter((r) => r.state !== 4).map((r) => r.id), cardTtl) : new Map<string, Card>(),
		quoteRates(),
		tokenPairs(),
		Promise.all(rows.map((r) => (r.state === 4 ? poolPrice(r) : undefined))),
	])
	return rows.map((r, i) => toLaunch(r, cardMap.get(r.id), rates, pairs, pools[i]))
}

// --- list ---

const SORTS: Record<ListSort, string> = { newest: 'newest', volume: 'volume_24h', mcap: 'market_cap', graduating: 'graduating' }

/**
 * One page of launches in the API's order for `sort`, graduated ones only with `phase` (cached 10 s). By market cap without
 * a search, the order is ours: sprout ranks graduated coins by their curve's last price, frozen at graduation, where this
 * API prices them in their pool.
 */
export async function sproutList(sort: ListSort, q: string, offset: number, limit: number, phase?: ListPhase): Promise<ListPage> {
	if (sort === 'mcap' && !q) {
		const rows = (await allRows()).filter((r) => phase !== 'graduated' || r.state === 4)
		const priced = await toLaunches(rows)
		const order = rows.map((r, i) => ({ r, mcap: priced[i].mcapUsd ?? 0 })).sort((a, b) => b.mcap - a.mcap)
		return { items: await toLaunches(order.slice(offset, offset + limit).map((x) => x.r), 60_000), total: rows.length }
	}
	const params = new URLSearchParams({ sort: SORTS[sort], limit: String(limit), cursor: String(offset) })
	if (q) params.set('q', q)
	if (phase === 'graduated') params.set('state', '4')
	const res = await cached(`memes:sprout:list:${params}`, 10_000, () => api<{ items: Row[]; total?: number }>(`/launches?${params}`))
	return { items: await toLaunches(res.items, 60_000), total: res.total }
}

/** Every launch the API lists (≈400, 4 requests; cached 60 s). For /tokens, venues and holdings. */
const allRows = () =>
	cached('memes:sprout:all', 60_000, async () => {
		const rows: Row[] = []
		for (let offset = 0; offset < 5_000; offset += 100) {
			const page = await api<{ items: Row[]; total?: number }>(`/launches?sort=newest&limit=100&cursor=${offset}`)
			rows.push(...page.items)
			if (page.items.length < 100) break
		}
		return rows.filter((r) => !r.hidden)
	})

/** Every listed launch, priced (no 24 h change). */
async function sproutAll(): Promise<MemeLaunch[]> {
	return toLaunches(await allRows())
}

// --- one launch ---

/** Parses 'sprout:<core>:<onchainId>'. */
export function parseSproutId(id: string): { core: Hex; onchainId: string } | undefined {
	const m = /^sprout:(0x[0-9a-fA-F]{40}):(\d{1,12})$/.exec(id)
	if (!m || !SPROUT_CORES.some((c) => c.toLowerCase() === m[1].toLowerCase())) return undefined
	return { core: getAddress(m[1]), onchainId: m[2] }
}

/** The API row of a launch (cached 10 s); undefined when sprout doesn't list it. */
async function row(core: Hex, onchainId: string): Promise<Row | undefined> {
	return cached(`memes:sprout:row:${core.toLowerCase()}:${onchainId}`, 10_000, async () => {
		try {
			return await api<Row>(`/launches/by-onchain/${onchainId}?core=${core}`)
		} catch (err) {
			if (err instanceof UpstreamError && / 404\b/.test(err.message)) return undefined
			throw err
		}
	})
}

export async function sproutLaunch(id: string): Promise<MemeLaunchDetail | undefined> {
	const ref = parseSproutId(id)
	if (!ref) return undefined
	const r = await row(ref.core, ref.onchainId)
	if (!r || r.hidden) return undefined
	const [[launch], trades] = await Promise.all([
		toLaunches([r], 10_000),
		cached(`memes:sprout:trades:${r.id}`, 10_000, () => api<{ items: ApiTrade[] }>(`/launches/${r.id}/trades?limit=50`)),
	])
	const decimals = r.pairDecimals ?? 18
	const detail: MemeLaunchDetail = { ...launch, contract: getAddress(r.core), trades: trades.items.map((t) => tradeOf(t, decimals)) }
	if (r.state === 1 && r.graduationPairTarget) detail.raised = { current: fromBase(BigInt(r.realPair || '0'), decimals), target: fromBase(BigInt(r.graduationPairTarget), decimals) }
	return detail
}

export async function sproutCandles(id: string, interval: CandleInterval, limit: number): Promise<MemeCandle[] | undefined> {
	const ref = parseSproutId(id)
	if (!ref) return undefined
	const r = await row(ref.core, ref.onchainId)
	if (!r) return undefined
	const decimals = r.pairDecimals ?? 18
	const res = await cached(`memes:sprout:candles:${r.id}:${interval}:${limit}`, 30_000, () =>
		api<{ items: ApiCandle[] }>(`/launches/${r.id}/candles?interval=${interval}&limit=${limit}`),
	)
	const wad = (s: string) => fromBase(BigInt(s), 18)
	return res.items.map((c) => ({ time: c.t, open: wad(c.o), high: wad(c.h), low: wad(c.l), close: wad(c.c), volume: fromBase(BigInt(c.v), decimals) }))
}

/** The holders of a launch, biggest first (at most 50; cached 30 s); undefined when sprout doesn't list it. */
export async function sproutHolders(id: string): Promise<MemeHolder[] | undefined> {
	const ref = parseSproutId(id)
	if (!ref) return undefined
	const r = await row(ref.core, ref.onchainId)
	if (!r || r.hidden) return undefined
	const res = await cached(`memes:sprout:holders:${r.id}`, 30_000, () => api<{ items: ApiHolder[] }>(`/launches/${r.id}/holders?limit=50`))
	const supply = BigInt(r.totalSupply ?? 10n ** 27n)
	return res.items.filter((h) => /^0x[0-9a-fA-F]{40}$/.test(h.address) && /^\d{1,40}$/.test(h.balance) && h.balance !== '0').map((h) => holderOf(h, r.creator, supply))
}

/** A launch's API row by its API id (cached 60 s): for a trade on a coin newer than the list of every launch. */
const rowById = (apiId: string) =>
	cached(`memes:sprout:row-id:${apiId}`, 60_000, async () => {
		try {
			return await api<Row>(`/launches/${encodeURIComponent(apiId)}`)
		} catch (err) {
			if (err instanceof UpstreamError && / 404\b/.test(err.message)) return undefined
			throw err
		}
	})

/** The latest trades over every sprout coin, newest first (cached 10 s). Trades of hidden coins are left out. */
export async function sproutRecentTrades(limit: number): Promise<MemeRecentTrade[]> {
	const [res, rows] = await Promise.all([cached(`memes:sprout:recent:${limit}`, 10_000, () => api<{ items: ApiTrade[] }>(`/trades/recent?limit=${limit}`)), allRows().catch(() => [] as Row[])])
	const byId = new Map(rows.map((r) => [r.id, r]))
	const missing = [...new Set(res.items.map((t) => String(t.launchId ?? '')).filter((id) => /^\d{1,12}$/.test(id) && !byId.has(id)))]
	for (const id of missing.slice(0, 5)) {
		const r = await rowById(id).catch(() => undefined)
		if (r) byId.set(id, r)
	}
	const out: MemeRecentTrade[] = []
	for (const t of res.items) {
		const r = byId.get(String(t.launchId ?? ''))
		if (!r || r.hidden) continue
		const meta = metaOf(r)
		const coin: MemeRecentTrade['coin'] = { id: launchIdOf(r), symbol: meta.symbol, name: meta.name }
		if (meta.image) coin.image = meta.image
		out.push(recentTradeOf(t, coin, { symbol: quoteInfo(r.quoteAsset).symbol, decimals: r.pairDecimals ?? 18 }))
	}
	return out
}

// --- venue (for curves.ts) ---

// getLaunchByToken reverts for a token that is no launch of that core; getLaunchToken answers the zero address for an
// unknown id. Both verified on all three cores (2026-12-18).
const coreAbi = parseAbi(['function getLaunchByToken(address token) view returns (uint256)', 'function getLaunchToken(uint256 launchId) view returns (address)'])

/** Rows the chain confirmed, as '<token>|<core>|<onchainId>' (lower case): a launch's core, id and token never change. */
const confirmed = new Set<string>()
/** Rows the chain contradicts, logged once each (bounded: the keys come from sprout's API). */
const contradicted = new Set<string>()

/** One view call on a core, decoded; undefined when it reverts. Throws when the node can't answer. */
function coreCall(core: Hex, functionName: 'getLaunchByToken' | 'getLaunchToken', args: readonly [Hex] | readonly [bigint]) {
	return { method: 'eth_call', params: [{ to: core, data: encodeFunctionData({ abi: coreAbi, functionName, args } as never) }, 'latest'] }
}

/**
 * The core and launch id of `token`'s launch, as sprout's API row `r` names them, once the chain backs them: the core is
 * one of sprout's LaunchpadCores, its getLaunchByToken(token) is the row's onchainId, and its getLaunchToken(onchainId)
 * is `token`. These two decide what a user approves and pays, so sprout's word alone never does. Undefined (logged once)
 * when the chain contradicts the row; throws when the chain can't be read, since "unknown" isn't "no".
 */
async function confirmLaunch(r: Row, token: Hex): Promise<{ core: Hex; curveId: string } | undefined> {
	const id = String(r.onchainId)
	const key = `${token}|${r.core}|${id}`.toLowerCase()
	const core = SPROUT_CORES.find((c) => c.toLowerCase() === String(r.core).toLowerCase())
	if (confirmed.has(key)) return { core: getAddress(core!), curveId: id }
	let ok = false
	if (core && /^\d{1,12}$/.test(id) && String(r.token).toLowerCase() === token.toLowerCase()) {
		const answers = await rpcMany<Hex>([coreCall(core, 'getLaunchByToken', [token]), coreCall(core, 'getLaunchToken', [BigInt(id)])])
		const [byToken, tokenOf] = answers.map((a, i) => {
			if (a instanceof Error) {
				if (/execution reverted/i.test(a.message)) return undefined
				throw new UpstreamError(`EVM RPC: ${a.message}`)
			}
			try {
				return decodeFunctionResult({ abi: coreAbi, functionName: i === 0 ? 'getLaunchByToken' : 'getLaunchToken', data: a } as never) as unknown
			} catch {
				return undefined
			}
		})
		ok = byToken === BigInt(id) && typeof tokenOf === 'string' && tokenOf.toLowerCase() === token.toLowerCase()
	}
	if (ok) {
		confirmed.add(key)
		return { core: getAddress(core!), curveId: id }
	}
	if (!contradicted.has(key)) {
		if (contradicted.size >= 1_000) contradicted.clear()
		contradicted.add(key)
		// The row's fields are the API's text: logged as data, cut short.
		console.warn("memes: sprout's API names a launch the chain doesn't confirm (treated as no curve):", { token, core: String(r.core).slice(0, 64), onchainId: id.slice(0, 32) })
	}
	return undefined
}

/**
 * The curve venue of a token launched on sprout, or undefined when it isn't one. The API index first, then each core on
 * chain; either way the row's core and launch id are checked on chain (confirmLaunch). Throws when sprout's API is down
 * and the chain says the token is a launch: "unknown" isn't "not a launch".
 */
export async function sproutVenue(token: Hex): Promise<CurveVenue | undefined> {
	const lower = token.toLowerCase()
	let r = (await allRows().catch(() => [] as Row[])).find((x) => x.token.toLowerCase() === lower)
	if (!r) {
		// Not in the API's list (hidden, new, or the API is down): ask each core which launch the token belongs to.
		const ids = await readMany(SPROUT_CORES.map((core) => ({ to: core, abi: coreAbi, functionName: 'getLaunchByToken', args: [token] })))
		for (let i = 0; i < SPROUT_CORES.length && !r; i++) {
			const onchainId = ids[i] as bigint | undefined
			// Ids start at 10000 on the current core and at 0 on the older ones.
			if (onchainId !== undefined && (onchainId > 0n || i > 0)) r = await row(SPROUT_CORES[i], onchainId.toString())
			if (r && r.token.toLowerCase() !== lower) r = undefined
		}
	}
	if (!r) return undefined
	const q = quoteInfo(r.quoteAsset)
	if (!q.token) return undefined
	const launch = await confirmLaunch(r, token)
	if (!launch) return undefined
	return {
		launchpad: 'sprout',
		token: getAddress(r.token),
		quoteDenom: r.bankDenom,
		tradable: r.state === 1,
		...(r.state === 4 ? { graduatedTo: r.graduationVenue === 'choice_v2' ? 'choice' : 'choice-cosmwasm' } : {}),
		tradeFeeBps: r.tradeFeeBps,
		launchId: launchIdOf(r),
		contract: launch.core,
		curveId: launch.curveId,
		quoteToken: q.token,
		quoteDecimals: r.pairDecimals ?? 18,
		quoteSymbol: q.symbol,
		nativeQuote: q.native,
	}
}

// --- holdings ---

type ProfileHolding = { launchId: string; core: string; onchainId: string; token: string; quoteAsset: number; currentBalance: string; spotPriceWad: string | null }

export async function sproutHoldings(owner: Hex): Promise<MemeHolding[]> {
	const profile = await cached(`memes:sprout:profile:${owner.toLowerCase()}`, 30_000, async () => {
		try {
			return await api<{ holdings: ProfileHolding[] }>(`/profiles/${owner.toLowerCase()}`)
		} catch (err) {
			if (err instanceof UpstreamError && / 404\b/.test(err.message)) return { holdings: [] }
			throw err
		}
	})
	const held = profile.holdings.filter((h) => BigInt(h.currentBalance || '0') > 0n)
	if (!held.length) return []
	const byId = new Map((await sproutAll()).map((l) => [l.id, l]))
	const rates = await quoteRates()
	const out: MemeHolding[] = []
	for (const h of held) {
		const launch = byId.get(launchIdOf(h))
		if (!launch) continue // hidden by sprout
		const amount = BigInt(h.currentBalance)
		const priceWad = h.spotPriceWad ? BigInt(h.spotPriceWad) : undefined
		const rate = rates.get(h.quoteAsset)
		const holding: MemeHolding = { launchId: launch.id, launchpad: 'sprout', token: launch.token, denom: launch.denom, symbol: launch.symbol, name: launch.name, amount: amount.toString() }
		if (launch.image) holding.image = launch.image
		// The profile's spot price is the curve's: frozen at graduation, so graduated coins use the pool price.
		const curve = priceWad !== undefined && rate !== undefined && launch.phase !== 'graduated'
		const value = curve ? num(fromBase((amount * priceWad) / 10n ** 18n, 18))! * rate : launch.priceUsd !== undefined ? num(fromBase(amount, 18))! * launch.priceUsd : undefined
		if (value !== undefined && Number.isFinite(value)) holding.valueUsd = value
		out.push(holding)
	}
	return out
}

// --- registry tokens (token registry, swap picker) ---

/** Every listed launch as a registry token, without fakes and copies of other tokens. No price: see sproutPrices(). */
export async function sproutTokens(): Promise<Token[]> {
	const [rows, pairs] = await Promise.all([allRows(), tokenPairs()])
	return rows
		.filter((r) => !warningOf(r))
		.map((r) => {
			const m = metaOf(r)
			const denom = denomOf(r, pairs)
			const t: Token = { denom, symbol: m.symbol, name: m.name, decimals: TOKEN_DECIMALS, kind: denom.startsWith('factory/') ? 'factory' : 'evm', erc20: getAddress(r.token), verified: false, sources: ['sprout'], launchpad: 'sprout' }
			if (m.image) t.logo = m.image
			return t
		})
}

/** Each listed launch's price in its quote asset (quote per coin, decimal string), where known. */
export async function sproutPrices(): Promise<{ denom: string; price: string; quoteDenom: string }[]> {
	return (await sproutAll()).filter((l) => l.price !== '0').map((l) => ({ denom: l.denom, price: l.price, quoteDenom: l.quote.denom }))
}
