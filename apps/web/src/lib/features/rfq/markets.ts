// TrueCurrent's markets: the exchange-module perpetuals its app lists (the BFF's /markets/tc), all margined in USDC.
import { deadline } from '$lib/deadline'
import { TC_MARKETS_URL } from './config'
import { dec, decOf, div, type Dec } from './decimal'

export type RfqMarket = {
	id: string
	/** 'BTC/USDC PERP'. */
	ticker: string
	/** 'BTC'. */
	symbol: string
	/** 'Bitcoin'. */
	name: string
	logo?: string
	categories: string[]
	/** Human ticks: quote per base, base. */
	priceTick: Dec
	quantityTick: Dec
	/** Smallest order value, USDC. */
	minNotional: Dec
	initialMarginRatio: Dec
	/** The exchange's taker fee on the notional, taken from the bank balance with the margin. */
	takerFeeRate: Dec
	/** floor(1 / initialMarginRatio). */
	maxLeverage: number
	/** For ordering the list (display only). */
	marketCap: number
}

type BffMarket = {
	ticker: string
	marketId: string
	isPerpetual: boolean
	marketStatus: string
	minPriceTickSize: string
	minQuantityTickSize: string
	minNotional: string
	initialMarginRatio: string
	takerFeeRate: string
	categories?: string[]
	marketCap?: number | null
	quoteToken: { decimals: number }
	baseToken: { symbol: string; name: string; logo?: string | null }
}

/** TrueCurrent's active perpetual markets, largest first. */
export async function fetchMarkets(init?: RequestInit): Promise<RfqMarket[]> {
	const res = await fetch(TC_MARKETS_URL, { ...init, signal: deadline(12_000, init?.signal) })
	if (!res.ok) throw new Error(`TrueCurrent's market list answered ${res.status}.`)
	const { data } = (await res.json()) as { data: BffMarket[] }
	return data
		.filter((m) => m.isPerpetual && m.marketStatus === 'active')
		.map(toMarket)
		.sort((a, b) => b.marketCap - a.marketCap || a.ticker.localeCompare(b.ticker))
}

function toMarket(m: BffMarket): RfqMarket {
	// The BFF gives the price tick and min notional in chain units (× 10^quote decimals), the quantity tick in base.
	const quoteUnit = decOf(10 ** m.quoteToken.decimals)
	const imr = decOf(m.initialMarginRatio)
	return {
		id: m.marketId,
		ticker: m.ticker,
		symbol: m.baseToken.symbol || m.ticker.split('/')[0]!,
		name: m.baseToken.name,
		logo: m.baseToken.logo || undefined,
		categories: m.categories ?? [],
		priceTick: div(decOf(m.minPriceTickSize), quoteUnit),
		quantityTick: decOf(m.minQuantityTickSize),
		minNotional: div(decOf(m.minNotional), quoteUnit),
		initialMarginRatio: imr,
		takerFeeRate: dec(m.takerFeeRate) ?? 0n,
		maxLeverage: Math.max(1, Math.floor(1 / Number(m.initialMarginRatio))),
		marketCap: m.marketCap ?? 0,
	}
}
