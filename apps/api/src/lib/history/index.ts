// What tokens cost before now, on one time grid per range (grid.ts). Each token's history comes from the first source
// that has a believable one: DefiLlama by CoinGecko id, its Helix market, the same coin in another form (or INJ for
// Hydro's tokens), its launchpad's candles. A token none of them has is left out. Histories are cached per token and
// range; the tokens missing from the cache are fetched together, one request per source.
import { getPrices } from '../tokens/prices'
import { getRegistry, type Registry } from '../tokens/registry'
import { swr } from '../tokens/util'
import { injFactor, sameCoin, type Erc20Lookup } from './forms'
import { geckoHistory, geckoIds } from './gecko'
import { grid, inQuote, plausible, RANGES, resample, type Point, type Range } from './grid'
import { helixMarkets, marketHistory, type Market } from './helix'
import { launchHistory, SourceDown } from './launchpad'

export type History = { range: Range; times: number[]; prices: Record<string, (number | null)[]> }

export const HISTORY_MAX_DENOMS = 80
/** Launchpad coins looked up per request: their sources are slow, and one coin after another. */
const LAUNCHES_PER_REQUEST = 10
/** How long an answer waits for the tokens being fetched; those still missing are left out (and cached for next time). */
const ANSWER_WAIT_MS = 3_500

/** What one request knows: the app's prices for the checks, and which sources each denom has. */
type Ctx = {
	range: Range
	slackMs: number
	prices: Record<string, number>
	registry: Registry
	ids: Map<string, string>
	markets: Map<string, Market[]>
	erc20: Erc20Lookup
	launchesLeft: number
}

// The lists that say which source each token has load with the server: the first request shouldn't wait for them.
geckoIds().catch(() => {})
getRegistry()
	.then(helixMarkets)
	.catch(() => {})

/** A launchpad coin past this request's share: looked up by a later one. */
class LaterRequest extends Error {}

const last = (points: readonly Point[]) => points.at(-1)?.[1]

/** The token's own history (DefiLlama, else Helix), or null when neither has a believable one. Cached. */
function own(denom: string, ctx: Ctx): Promise<Point[] | null> {
	return swr(`history:own:${ctx.range}:${denom}`, RANGES[ctx.range].ttlMs, () => loadOwn(denom, ctx))
}

const hasOwn = (denom: string, ctx: Ctx) => ctx.ids.has(denom) || ctx.markets.has(denom)

async function loadOwn(denom: string, ctx: Ctx): Promise<Point[] | null> {
	// Helix is asked at the same time as DefiLlama, not after it: one answer's wait instead of two when the id's history
	// turns out wrong or missing.
	const markets = ctx.markets.get(denom) ?? []
	const helix = Promise.all([
		Promise.all(markets.map((m) => marketHistory(m.id, ctx.range))),
		markets.some((m) => m.quote === 'inj') ? own('inj', ctx) : null,
	])
	helix.catch(() => {}) // awaited below unless DefiLlama answers first
	const id = ctx.ids.get(denom)
	if (id) {
		const points = await geckoHistory(id, ctx.range)
		if (plausible(last(points), ctx.prices[denom])) return points
	}
	const [candles, inj] = await helix
	for (const [i, m] of markets.entries()) {
		// A dollar stablecoin quote is taken at $1, an INJ quote at INJ's price then.
		const points = m.quote === 'inj' ? (inj ? inQuote(candles[i], inj) : []) : candles[i]
		if (plausible(last(points), ctx.prices[denom])) return points
	}
	return null
}

/** The token's history from the first source that has one, or null. Cached. */
function history(denom: string, ctx: Ctx): Promise<Point[] | null> {
	return swr(`history:${ctx.range}:${denom}`, RANGES[ctx.range].ttlMs, () => load(denom, ctx))
}

async function load(denom: string, ctx: Ctx): Promise<Point[] | null> {
	if (hasOwn(denom, ctx)) {
		const points = await own(denom, ctx)
		if (points) return points
	}
	const factor = injFactor(denom, ctx.prices)
	if (factor !== undefined) {
		const inj = await own('inj', ctx)
		return inj && inj.map(([t, p]): Point => [t, p * factor])
	}
	for (const other of sameCoin(denom, ctx.erc20)) {
		if (!hasOwn(other, ctx)) continue
		const points = await own(other, ctx)
		// The same coin by construction; the app may have no price of its own for this form to check against.
		if (points && (ctx.prices[denom] === undefined || plausible(last(points), ctx.prices[denom]))) return points
	}
	const token = ctx.registry.byDenom.get(denom)
	if (token?.launchpad && token.erc20) return launchpadHistory(denom, token.launchpad, token.erc20, ctx)
	return null
}

async function launchpadHistory(denom: string, launchpad: 'sprout' | 'runup', token: `0x${string}`, ctx: Ctx): Promise<Point[] | null> {
	// Thrown, not null: null would be cached as "has no history", where this one wasn't looked at yet.
	if (ctx.launchesLeft-- <= 0) throw new LaterRequest()
	const launch = await launchHistory(launchpad, token, ctx.range)
	if (!launch) return null
	const quote = hasOwn(launch.quote, ctx) ? await own(launch.quote, ctx) : null
	// Without the quote's history, its price now (a dollar stablecoin's when the app has none).
	const now = ctx.prices[launch.quote] ?? (ctx.registry.byDenom.get(launch.quote)?.symbol === 'USDC' ? 1 : undefined)
	const points = quote ? inQuote(launch.points, quote) : now ? launch.points.map(([t, p]): Point => [t, p * now]) : []
	return plausible(last(points), ctx.prices[denom]) ? points : null
}

const lookups = new WeakMap<Registry, Erc20Lookup>()

/** The registry's ERC-20 forms both ways; an 'erc20:' denom is its own ERC-20, so a bank denom of another name wins. */
function erc20Lookup(registry: Registry): Erc20Lookup {
	let lookup = lookups.get(registry)
	if (!lookup) {
		const byAddress = new Map<string, string>()
		for (const t of registry.tokens) {
			const key = t.erc20?.toLowerCase()
			if (key && (!byAddress.has(key) || !t.denom.startsWith('erc20:'))) byAddress.set(key, t.denom)
		}
		lookup = { erc20Of: (denom) => registry.byDenom.get(denom)?.erc20, denomOfErc20: (address) => byAddress.get(address.toLowerCase()) }
		lookups.set(registry, lookup)
	}
	return lookup
}

/** A source of the lists that can't be read leaves its tokens out, until it can. */
function orEmpty<K, V>(load: Promise<Map<K, V>>, what: string): Promise<Map<K, V>> {
	return load.catch((err) => {
		console.warn(`price history: ${what} unavailable:`, err instanceof Error ? err.message : err)
		return new Map<K, V>()
	})
}

export async function getHistory(denoms: string[], range: Range): Promise<History> {
	const registry = await getRegistry()
	const [prices, ids, markets] = await Promise.all([getPrices(), orEmpty(geckoIds(), 'CoinGecko ids'), orEmpty(helixMarkets(registry), 'Helix markets')])
	const { stepMs } = RANGES[range]
	const ctx: Ctx = { range, slackMs: stepMs / 2, prices, registry, ids, markets, erc20: erc20Lookup(registry), launchesLeft: LAUNCHES_PER_REQUEST }
	// Only tokens something knows get a cache entry: the keys come from callers.
	const known = (d: string) => registry.byDenom.has(d) || hasOwn(d, ctx)

	let timer: ReturnType<typeof setTimeout> | undefined
	const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ANSWER_WAIT_MS)))
	const found = await Promise.all(
		denoms.map((d) =>
			known(d)
				? Promise.race([
						history(d, ctx).catch((err) => {
							if (!(err instanceof LaterRequest || err instanceof SourceDown)) console.warn(`price history of ${d.slice(0, 80)} (${range}):`, err instanceof Error ? err.message : err)
							return null
						}),
						late,
					])
				: null,
		),
	)
	clearTimeout(timer)

	const times = grid(range)
	const out: History = { range, times, prices: {} }
	denoms.forEach((d, i) => {
		const points = found[i]
		if (!points?.length) return
		const series = resample(points, times, ctx.slackMs)
		if (series.some((p) => p !== null)) out.prices[d] = series
	})
	return out
}
