// Spot and perpetual markets of Injective's exchange module (from the indexer), their 24h stats (chronos) and the live
// figures of a perp (mark price, funding, open interest).
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { chainExchangeV2, indexerDerivatives, indexerSpot } from '$lib/injective/clients'
import { lcd } from '$lib/injective/rpc'
import { loadTokens, tokens, tokenOf } from '$lib/tokens/tokens.svelte'
import type { Token } from '$lib/tokens/types'
import { BigNumber, big, ZERO } from './math'
import { withTimeout } from '$lib/poll'

export type MarketKind = 'spot' | 'perp'

export type Market = {
	id: string
	kind: MarketKind
	/** 'INJ/USDT', 'INJ/USDC PERP'. */
	ticker: string
	baseSymbol: string
	quoteSymbol: string
	/** Spot only: perps have an oracle, not a base token. */
	baseDenom?: string
	quoteDenom: string
	/** Spot: the indexer's logo. Perps: TrueCurrent's, when the perps page joins its list. */
	baseLogo?: string
	quoteLogo?: string
	/** Spot: the base token's decimals. Perps: 0 (their quantities are human already). */
	baseDecimals: number
	quoteDecimals: number
	/** Tick sizes and the minimum order value, human (quote per base, base, quote). */
	priceTick: BigNumber
	quantityTick: BigNumber
	minNotional: BigNumber
	makerFeeRate: BigNumber
	takerFeeRate: BigNumber
	/** Perps only (0 for spot). */
	initialMarginRatio: BigNumber
	maintenanceMarginRatio: BigNumber
	/** floor(1 / initialMarginRatio) for perps, 1 for spot. */
	maxLeverage: number
	/** Seconds between funding payments (perps). */
	fundingInterval: number
}

/** 24h stats from chronos (display only). `change` is a fraction: -0.0466 = -4.66%. Volume is in quote. */
export type Summary = { price: number; open: number; high: number; low: number; volume: number; change: number }

/** Mark price, last hourly funding rate, next funding time (unix s) and open interest (one side, in base). */
export type PerpStats = { markPrice?: BigNumber; fundingRate?: BigNumber; nextFundingAt?: number; openInterest?: BigNumber }

const STABLES = new Set(['USDT', 'USDC', 'USDC.e', 'USDCet', 'USDCnb', 'USDe', 'USDY', 'DAI'])

/**
 * The base token of a market for icons: the registry's token when known (by denom, or by symbol for perps). A perp the
 * registry doesn't know shows `baseLogo` (TrueCurrent's, set by the perps page).
 */
export function baseToken(m: Market): Token {
	if (m.baseDenom) return withMeta(m.baseDenom, m.baseSymbol, m.baseLogo)
	const listed = tokens.list.find((t) => t.verified && t.symbol === m.baseSymbol)
	return listed ?? { denom: `perp:${m.baseSymbol}`, symbol: m.baseSymbol, name: m.baseSymbol, decimals: 0, logo: m.baseLogo, kind: 'other', verified: true, sources: [] }
}

export const quoteToken = (m: Market): Token => withMeta(m.quoteDenom, m.quoteSymbol, m.quoteLogo)

// The registry may not know a denom (or its logo) yet: the indexer's metadata fills in the symbol and logo.
function withMeta(denom: string, symbol: string, logo: string | undefined): Token {
	const listed = tokens.byDenom[denom]
	if (listed) return listed.logo || !logo ? listed : { ...listed, logo }
	return { ...tokenOf(denom), symbol, logo }
}

/** 'BTC/USDC' for the ticker 'BTC/USDC PERP': on the perps page and in its tables every market is a perp. */
export const pairName = (m: Market) => m.ticker.replace(/\s+PERP$/i, '')

/** USD per unit of the quote token, when known (stablecoins count as $1 when the registry has no price yet). */
export function quoteUsd(m: Market): number | undefined {
	return tokens.prices[m.quoteDenom] ?? (STABLES.has(m.quoteSymbol) ? 1 : undefined)
}

// --- Markets -------------------------------------------------------------------------------------------------------

// Market parameters change rarely: one load serves the page and the portfolio for a few minutes. Spot and perps are
// loaded and cached apart, so the perps page doesn't wait for the spot list (and the other way round).
const MARKETS_TTL = 5 * 60_000
// The indexer sometimes stalls a connection for 30 s: a list that hasn't come by then fails, and the page offers Retry.
const MARKETS_TIMEOUT = 15_000
const marketsCache = new Map<MarketKind, { at: number; promise: Promise<Market[]> }>()

/** All active markets of these kinds (default: spot and perps), cached for 5 minutes per kind. */
export async function fetchMarkets(kinds: MarketKind[] = ['spot', 'perp']): Promise<Market[]> {
	return (await Promise.all(kinds.map(marketsOf))).flat()
}

function marketsOf(kind: MarketKind): Promise<Market[]> {
	const hit = marketsCache.get(kind)
	if (hit && Date.now() - hit.at < MARKETS_TTL) return hit.promise
	const promise = withTimeout(kind === 'spot' ? loadSpot() : loadPerps(), MARKETS_TIMEOUT)
	marketsCache.set(kind, { at: Date.now(), promise })
	promise.catch(() => marketsCache.delete(kind))
	return promise
}

// The token list fills in decimals the indexer leaves out: markets that need them wait for it, the others don't.
const listFor = async (missing: boolean) => {
	if (missing && !tokens.loaded) await loadTokens()
}

async function loadSpot(): Promise<Market[]> {
	const spots = await indexerSpot.fetchMarkets({ marketStatus: 'active' })
	await listFor(spots.some((s) => s.baseToken?.decimals === undefined || s.quoteToken?.decimals === undefined))
	const list: Market[] = []
	for (const s of spots) {
		const baseDecimals = s.baseToken?.decimals ?? tokens.byDenom[s.baseDenom]?.decimals
		const quoteDecimals = s.quoteToken?.decimals ?? tokens.byDenom[s.quoteDenom]?.decimals
		// Without both decimals no price or quantity can be converted safely: such a market is left out.
		if (s.marketStatus !== 'active' || baseDecimals === undefined || quoteDecimals === undefined) continue
		const [baseSymbol = '?', quoteSymbol = '?'] = s.ticker.split('/')
		list.push({
			id: s.marketId,
			kind: 'spot',
			ticker: s.ticker,
			baseSymbol: s.baseToken?.symbol || baseSymbol,
			quoteSymbol: s.quoteToken?.symbol || quoteSymbol,
			baseDenom: s.baseDenom,
			quoteDenom: s.quoteDenom,
			baseLogo: s.baseToken?.logo || undefined,
			quoteLogo: s.quoteToken?.logo || undefined,
			baseDecimals,
			quoteDecimals,
			priceTick: big(s.minPriceTickSize).shiftedBy(baseDecimals - quoteDecimals),
			quantityTick: big(s.minQuantityTickSize).shiftedBy(-baseDecimals),
			minNotional: big(s.minNotional).shiftedBy(-quoteDecimals),
			makerFeeRate: big(s.makerFeeRate),
			takerFeeRate: big(s.takerFeeRate),
			initialMarginRatio: ZERO,
			maintenanceMarginRatio: ZERO,
			maxLeverage: 1,
			fundingInterval: 0,
		})
	}
	return list
}

async function loadPerps(): Promise<Market[]> {
	const derivatives = await indexerDerivatives.fetchMarkets({ marketStatus: 'active' })
	await listFor(derivatives.some((d) => d.quoteToken?.decimals === undefined))
	const list: Market[] = []
	for (const d of derivatives) {
		if (d.marketStatus !== 'active' || !('isPerpetual' in d) || !d.isPerpetual) continue
		const quoteDecimals = d.quoteToken?.decimals ?? tokens.byDenom[d.quoteDenom]?.decimals
		if (quoteDecimals === undefined) continue
		const [baseSymbol = '?', rest = '?'] = d.ticker.split('/')
		const imr = big(d.initialMarginRatio)
		list.push({
			id: d.marketId,
			kind: 'perp',
			ticker: d.ticker,
			baseSymbol,
			quoteSymbol: d.quoteToken?.symbol || rest.replace(/\s+PERP$/i, ''),
			quoteDenom: d.quoteDenom,
			quoteLogo: d.quoteToken?.logo || undefined,
			baseDecimals: 0,
			quoteDecimals,
			priceTick: big(d.minPriceTickSize).shiftedBy(-quoteDecimals),
			quantityTick: big(d.minQuantityTickSize),
			minNotional: big(d.minNotional).shiftedBy(-quoteDecimals),
			makerFeeRate: big(d.makerFeeRate),
			takerFeeRate: big(d.takerFeeRate),
			initialMarginRatio: imr,
			maintenanceMarginRatio: big(d.maintenanceMarginRatio),
			maxLeverage: imr.gt(0) ? Math.max(1, big(1).div(imr).integerValue(BigNumber.ROUND_FLOOR).toNumber()) : 1,
			fundingInterval: Number(('perpetualMarketInfo' in d && d.perpetualMarketInfo?.fundingInterval) || 3600),
		})
	}
	return list
}

/** 24h volume in USD, when the quote's price is known. */
export function volumeUsd(m: Market, summaries: Record<string, Summary>): number | undefined {
	const volume = summaries[m.id]?.volume
	const usd = quoteUsd(m)
	return volume === undefined || usd === undefined ? undefined : volume * usd
}

// --- 24h stats -------------------------------------------------------------------------------------------------------

type ChronosSummary = { marketId: string; open: number; high: number; low: number; volume: number; price: number; change: number }

/** 24h stats of every market of these kinds (default: spot and perps), by market id. */
export async function fetchSummaries(init?: RequestInit, kinds: MarketKind[] = ['spot', 'perp']): Promise<Record<string, Summary>> {
	const get = async (kind: MarketKind) => {
		const res = await fetch(`${ENDPOINTS.indexer}/api/chronos/v1/${kind === 'spot' ? 'spot' : 'derivative'}/market_summary_all?resolution=24h`, { ...init, signal: deadline(12_000, init?.signal) })
		if (!res.ok) throw new Error(`Market stats failed (${res.status}).`)
		return (await res.json()) as ChronosSummary[]
	}
	const out: Record<string, Summary> = {}
	for (const s of (await Promise.all(kinds.map(get))).flat()) out[s.marketId] = { price: s.price, open: s.open, high: s.high, low: s.low, volume: s.volume, change: s.change / 100 }
	return out
}

// --- Perp figures ----------------------------------------------------------------------------------------------------

type LcdDerivativeMarket = { market?: { mark_price?: string; perpetual_info?: { market_info?: { next_funding_timestamp?: string } } } }

const STATS_TIMEOUT = 10_000

/**
 * Mark price, funding and open interest of a perp. They come from three sources: `on` gets each one's figures as soon as
 * it answers, so a slow one doesn't hold the others; undefined when it failed or took over 10 s. Resolves after the last.
 */
export async function loadPerpStats(m: Market, on: (figures: PerpStats) => void): Promise<void> {
	const read = <T>(request: Promise<T>, figures: (answer: T | undefined) => PerpStats) =>
		withTimeout(request, STATS_TIMEOUT).then(
			(answer) => on(figures(answer)),
			() => on(figures(undefined)),
		)
	await Promise.all([
		// The v2 query answers in human units.
		read(lcd<LcdDerivativeMarket>(`/injective/exchange/v2/derivative/markets/${m.id}`), (res) => {
			const mark = res?.market?.mark_price
			const next = res?.market?.perpetual_info?.market_info?.next_funding_timestamp
			return { markPrice: mark ? big(mark) : undefined, nextFundingAt: next ? Number(next) : undefined }
		}),
		read(indexerDerivatives.fetchFundingRates({ marketId: m.id, pagination: { limit: 1 } }), (res) => {
			const rate = res?.fundingRates[0]?.rate
			return { fundingRate: rate ? big(rate) : undefined }
		}),
		// A Dec (×1e18) of the total of both sides: longs always equal shorts, so one side is half.
		read(chainExchangeV2.fetchOpenInterest(m.id), (res) => {
			const balance = res?.amount?.balance
			return { openInterest: balance ? big(balance).shiftedBy(-18).div(2) : undefined }
		}),
	])
}
