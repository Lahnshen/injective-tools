// The perps page's markets: the chain's active perpetuals (trade/markets.ts) joined by market id with TrueCurrent's
// list (rfq/markets.ts). A market in that list is quoted by TrueCurrent's makers, so its orders go through RFQ; the list
// also gives categories, and a logo and name where the token registry has none.
import { fetchMarkets as fetchTcMarkets, type RfqMarket } from '$lib/features/rfq/markets'
import { fetchMarkets, volumeUsd, type Market, type Summary } from '$lib/features/trade/markets'
import { withTimeout } from '$lib/poll'
import { tokens } from '$lib/tokens/tokens.svelte'

export type PerpMarket = Market & {
	/** TrueCurrent's market, when its makers quote this one. */
	rfq?: RfqMarket
	/** TrueCurrent's categories ('crypto', 'stocks', 'macro'…); none for a market it doesn't list. */
	categories: string[]
	/** 'Bitcoin', or the symbol when TrueCurrent doesn't name it. */
	baseName: string
}

const DEFAULT_TICKER = 'BTC/USDC PERP'

// Coins TrueCurrent leaves without a category (or doesn't list), checked by hand on 2026-12-25. Its other uncategorized
// markets are currencies, metals, oil and funds.
const KNOWN_COINS = new Set(['BTC', 'ETH', 'SOL', 'INJ', 'ARB', 'SEI', 'PUMP', 'CASHCAT', 'GRAM'])

/**
 * Whether a market trades a coin (the selector's Crypto tab) or something else: stocks, indices, currencies, metals (its
 * "Stocks and more"). TrueCurrent's categories decide where it gives one ('crypto' or 'meme'); else the token registry
 * (a verified token with the base's symbol) or the short list above.
 */
export function isCoin(m: PerpMarket): boolean {
	if (m.categories.length) return m.categories.includes('crypto') || m.categories.includes('meme')
	return KNOWN_COINS.has(m.baseSymbol) || tokens.list.some((t) => t.verified && t.symbol === m.baseSymbol)
}

/**
 * Every active perp, with TrueCurrent's details where it lists the market. When its list doesn't load, the markets come
 * without them (every order then goes to the orderbook) and `rfqFailed` says so.
 */
export async function fetchPerpMarkets(): Promise<{ markets: PerpMarket[]; rfqFailed: boolean }> {
	// TrueCurrent's list answers in under a second; one that hangs must not hold the page (its markets then trade on the book).
	const [chain, tc] = await Promise.all([fetchMarkets(['perp']), withTimeout(fetchTcMarkets(), 8_000).catch(() => undefined)])
	const byId = new Map((tc ?? []).map((m) => [m.id, m]))
	const markets = chain
		.map((m): PerpMarket => {
			const rfq = byId.get(m.id)
			return { ...m, baseLogo: m.baseLogo ?? rfq?.logo, rfq, categories: rfq?.categories ?? [], baseName: rfq?.name || m.baseSymbol }
		})
	return { markets, rfqFailed: !tc }
}

/** BTC/USDC PERP, else the busiest market. */
export function defaultMarket(markets: PerpMarket[], summaries: Record<string, Summary>): PerpMarket | undefined {
	return markets.find((m) => m.ticker === DEFAULT_TICKER) ?? byVolume(markets, summaries)[0]
}

/** Busiest first (24h volume in USD); markets without a volume last, by ticker. */
export function byVolume<T extends Market>(markets: T[], summaries: Record<string, Summary>): T[] {
	return markets
		.map((m) => ({ m, usd: volumeUsd(m, summaries) ?? -1 }))
		.sort((a, b) => b.usd - a.usd || a.m.ticker.localeCompare(b.m.ticker))
		.map((x) => x.m)
}
