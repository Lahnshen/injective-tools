// USD prices by denom: InjectiveLabs' asset price service first, then Helix spot mid prices against USDT/USDC, then
// 1 for the verified USDT/USDC denoms that are still unpriced. A CW20 ('cw20:<addr>') gets its adapter denom's price.
// Meme launchpad coins (sprout.fun, runup.fun) come last, from their curve or pool price, where nothing else priced them.
// Hydro's INJ liquid staking tokens are valued in INJ at their redemption rate instead of their thin markets.
// No price beats a wrong one: stale service prices and mid prices of one-sided or very wide books are dropped, and so is
// a market price of an unverified token whose book is too thin to sell into (a bot quoting a few dollars around a high
// price would otherwise make a worthless token a fortune in its holders' net worth).
import { INDEXER } from '../../config'
import { cached } from '../cache'
import { getJson, lcd, wasmQuery } from '../http'
import { USDC_DENOM } from '../memes/constants'
import type { MemePrice } from '../memes/tokens'
import { CW20_ADAPTER } from './denoms'
import { getRegistry, HYDRO_DENOMS } from './registry'

const ASSET_PRICE_URL = 'https://k8s.mainnet.asset.injective.network/asset-price/v1/denoms?withPrice=true'
const PRICES_TTL_MS = 60_000

/**
 * The service keeps a token's last known price forever: about a third of its prices are months old (one unverified
 * meme still shows $540 from a single trade in June). CoinGecko-backed prices refresh within minutes.
 */
const SERVICE_MAX_AGE_MS = 7 * 24 * 3600_000
/** A mid price only means something when both sides of the book are near it. */
const MAX_SPREAD = 0.25
/**
 * An unverified token's market price counts only when its book's best 5 levels hold this much (USD) on each side. Measured
 * Dec 2026: BILLS/INJ quoted ~$37k a coin with ~$3 on each side.
 */
const MIN_DEPTH_USD = 1_000
const DEPTH_LEVELS = 5

/**
 * The asset price service answers { [denom]: { denom, price?: { price, last_updated, metadata.source } … } }. A price it
 * took from an Injective market (source 'injective', not CoinGecko) is kept for verified tokens only: an unverified token's
 * market price goes through the depth check in helixPrices instead.
 */
async function assetServicePrices(verified: (denom: string) => boolean): Promise<Record<string, number>> {
	type Entry = { denom: string; price?: { price?: number; last_updated?: string; metadata?: { source?: string } | null } | null }
	const res = await getJson<Record<string, Entry>>(ASSET_PRICE_URL, {}, 20_000)
	const out: Record<string, number> = {}
	const oldest = Date.now() - SERVICE_MAX_AGE_MS
	for (const [denom, entry] of Object.entries(res)) {
		const price = entry?.price?.price
		const updated = Date.parse(entry?.price?.last_updated ?? '')
		const id = entry.denom || denom
		if (entry?.price?.metadata?.source === 'injective' && !verified(id)) continue
		if (typeof price === 'number' && Number.isFinite(price) && price > 0 && updated >= oldest) out[id] = price
	}
	return out
}

type FullSpotMarket = {
	market: { market_id: string; base_denom: string; quote_denom: string; base_decimals: number; quote_decimals: number }
	mid_price_and_tob?: { mid_price: string | null; best_buy_price: string | null; best_sell_price: string | null } | null
}

type HelixPrice = { quote: string; price: number; /** The thinner side of the book's best levels, in quote units; unverified bases only. */ depth?: number }

/**
 * Mid prices of active Helix spot markets quoted in one of `quotes`, per base denom, in units of that quote. A chain
 * price is quote base units per base base unit, so the human price is price × 10^(baseDecimals − quoteDecimals).
 * Markets of unverified bases also get their book's depth (0 when the indexer couldn't tell).
 */
async function helixPrices(quotes: Set<string>, verified: (denom: string) => boolean): Promise<Record<string, HelixPrice>> {
	const res = await lcd<{ markets: FullSpotMarket[] }>('/injective/exchange/v1beta1/spot/full_markets?status=Active&with_mid_price_and_tob=true', 20_000)
	const priced: { id: string; base: string; quote: string; price: number; scale: number; quoteScale: number }[] = []
	for (const { market, mid_price_and_tob } of res.markets) {
		const mid = Number(mid_price_and_tob?.mid_price)
		const bid = Number(mid_price_and_tob?.best_buy_price)
		const ask = Number(mid_price_and_tob?.best_sell_price)
		if (!quotes.has(market.quote_denom) || !(mid > 0 && bid > 0 && ask > 0) || (ask - bid) / mid > MAX_SPREAD) continue
		const scale = 10 ** (market.base_decimals - market.quote_decimals)
		const price = mid * scale
		if (Number.isFinite(price)) priced.push({ id: market.market_id, base: market.base_denom, quote: market.quote_denom, price, scale, quoteScale: 10 ** market.quote_decimals })
	}
	const thin = priced.filter((m) => !verified(m.base))
	const depths = await bookDepths(thin.map((m) => m.id)).catch((err) => {
		console.warn('Helix order books unavailable, unverified tokens go unpriced:', err instanceof Error ? err.message : err)
		return new Map<string, number>()
	})
	const out: Record<string, HelixPrice> = {}
	for (const m of priced) {
		// Depth in quote base units → quote units.
		const depth = verified(m.base) ? undefined : (depths.get(m.id) ?? 0) / m.quoteScale
		// A stablecoin quote beats an INJ quote for the same base: it needs no second price.
		const have = out[m.base]
		if (!have || (have.quote === 'inj' && m.quote !== 'inj')) out[m.base] = { quote: m.quote, price: m.price, ...(depth !== undefined && { depth }) }
	}
	return out
}

/**
 * Per market, the thinner side of its best DEPTH_LEVELS levels in quote base units (price × quantity), from the indexer
 * (at most 100 markets per request).
 */
async function bookDepths(marketIds: string[]): Promise<Map<string, number>> {
	type Level = { price: string; quantity: string }
	type Books = { orderbooks?: { marketId: string; orderbook?: { buys?: Level[]; sells?: Level[] } }[] }
	const out = new Map<string, number>()
	for (let i = 0; i < marketIds.length; i += 100) {
		const query = marketIds.slice(i, i + 100).map((id) => `marketIds=${id}`).join('&')
		const res = await getJson<Books>(`${INDEXER}/api/exchange/spot/v2/orderbooks?${query}&depth=${DEPTH_LEVELS}`, {}, 15_000)
		const side = (levels: Level[] = []) => levels.slice(0, DEPTH_LEVELS).reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0)
		for (const { marketId, orderbook } of res.orderbooks ?? []) {
			const depth = Math.min(side(orderbook?.buys), side(orderbook?.sells))
			if (Number.isFinite(depth)) out.set(marketId, depth)
		}
	}
	return out
}

/** How long a price refresh waits for the meme coins' prices; without them in time, it goes on without. */
const MEMES_WAIT_MS = 5_000

/** Meme coin prices in their quote asset (lib/memes/tokens.ts, imported when needed: it reads this module), or none. */
async function memePrices(): Promise<MemePrice[]> {
	try {
		const load = import('../memes/tokens').then((m) => m.memePrices())
		return await Promise.race([load, new Promise<MemePrice[]>((resolve) => setTimeout(() => resolve([]), MEMES_WAIT_MS))])
	} catch (err) {
		console.warn('meme coin prices unavailable:', err instanceof Error ? err.message : err)
		return []
	}
}

const YINJ_CONTRACT = 'inj14uqj744gah8hmdzjgkkcj6cs9knqtys0hm32pu'
let yinjFailing = false

/**
 * INJ per yINJ, what an unstake pays (docs/research/hydro.md §1c): the contract's total_bonded over the yINJ bank supply.
 * Cached 5 min; it only grows, slowly (~1.076 in Dec 2026).
 */
const yinjRate = () =>
	cached('tokens:yinj-rate', 5 * 60_000, async () => {
		const [state, supply] = await Promise.all([
			wasmQuery<{ total_bonded: string }>(YINJ_CONTRACT, { state: {} }),
			lcd<{ amount: { amount: string } }>(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(HYDRO_DENOMS.yinj)}`),
		])
		const bonded = BigInt(state.total_bonded)
		const shares = BigInt(supply.amount.amount)
		if (bonded <= 0n || shares <= 0n) throw new Error(`yINJ contract reports ${bonded} bonded for ${shares} shares`)
		return Number((bonded * 10n ** 12n) / shares) / 1e12
	})

async function load(): Promise<Record<string, number>> {
	const registry = await getRegistry()
	const stables = new Set(registry.tokens.filter((t) => t.verified && (t.symbol === 'USDT' || t.symbol === 'USDC')).map((t) => t.denom))
	const verified = (denom: string) => denom === 'inj' || registry.byDenom.get(denom)?.verified === true
	// Many meme coins trade only against INJ on Helix; those prices are converted with INJ's USD price below.
	const [service, helix, memes, yinj] = await Promise.allSettled([
		assetServicePrices(verified),
		helixPrices(new Set([...stables, 'inj']), verified),
		memePrices(),
		yinjRate(),
	])
	if (service.status === 'rejected') console.warn('asset price service failed:', service.reason instanceof Error ? service.reason.message : service.reason)
	if (helix.status === 'rejected') console.warn('Helix spot prices failed:', helix.reason instanceof Error ? helix.reason.message : helix.reason)
	if (service.status === 'rejected' && helix.status === 'rejected') throw service.reason

	const prices: Record<string, number> = {}
	if (service.status === 'fulfilled') Object.assign(prices, service.value) // the service wins where both have a price
	for (const denom of stables) prices[denom] ??= 1
	if (helix.status === 'fulfilled') {
		const usd = (quote: string) => (quote === 'inj' ? (prices.inj ?? helix.value.inj?.price) : 1)
		for (const [denom, { quote, price, depth }] of Object.entries(helix.value)) {
			const quoteUsd = usd(quote)
			if (!quoteUsd || (depth !== undefined && depth * quoteUsd < MIN_DEPTH_USD)) continue
			prices[denom] ??= price * quoteUsd
		}
	}
	// The CW20 and its adapter denom are the same asset 1:1; price services only know the adapter denom.
	for (const t of registry.tokens) {
		const adapterPrice = t.kind === 'cw20' && t.cw20 ? prices[`factory/${CW20_ADAPTER}/${t.cw20}`] : undefined
		if (adapterPrice !== undefined) prices[t.denom] ??= adapterPrice
	}
	// Meme coins last: a curve price in INJ times INJ's price, one in USDC at 1, another quote (SAI, SPROUT) at its price.
	if (memes.status === 'fulfilled')
		for (const m of memes.value) {
			const quoteUsd = m.quoteDenom === 'inj' ? prices.inj : m.quoteDenom === USDC_DENOM ? 1 : prices[m.quoteDenom]
			const usd = Number(m.price) * (quoteUsd ?? Number.NaN)
			if (Number.isFinite(usd) && usd > 0) prices[m.denom] ??= usd
		}
	// Hydro: hINJ (both forms) and fhINJ (farmed hINJ) at 1 INJ, as Hydro's app and lending oracle value them; yINJ at its
	// rate. Without the rate, yINJ keeps whatever price it had from the sources above.
	const inj = prices.inj
	if (inj) {
		for (const denom of [HYDRO_DENOMS.hinj, HYDRO_DENOMS.hinjBank, HYDRO_DENOMS.fhinj]) prices[denom] = inj
		if (yinj.status === 'fulfilled') prices[HYDRO_DENOMS.yinj] = inj * yinj.value
	}
	if (yinj.status === 'rejected' && !yinjFailing) console.warn('yINJ rate unavailable:', yinj.reason instanceof Error ? yinj.reason.message : yinj.reason)
	yinjFailing = yinj.status === 'rejected'
	return prices
}

/** USD price by denom (cached 60 s). */
export const getPrices = () => cached('tokens:prices', PRICES_TTL_MS, load)

/**
 * Reading them takes a second or more. For half an hour after a visitor asked, they're read again before they're a minute
 * old, so that the next one doesn't wait.
 */
const WARM_MS = 30 * 60_000
let askedAt = 0
export function pricesForVisitor() {
	askedAt = Date.now()
	return getPrices()
}
setInterval(() => {
	if (Date.now() - askedAt < WARM_MS) cached('tokens:prices', 0, load).catch(() => {}) // the next caller is told
}, PRICES_TTL_MS - 10_000).unref?.()
