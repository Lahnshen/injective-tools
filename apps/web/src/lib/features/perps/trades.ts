// A market's latest trades, for the perps page's Trades list: the indexer's REST gateway, taker side only (every trade is
// reported once for the taker and once for the maker). RFQ trades ('synthetic', settled by TrueCurrent's contract) count too.
import { deadline } from '$lib/deadline'
import { humanPrice, humanQuantity, type BigNumber } from '$lib/features/trade/math'
import type { Market } from '$lib/features/trade/markets'
import { ENDPOINTS } from '$lib/injective/config'

export type MarketTrade = { id: string; price: BigNumber; quantity: BigNumber; isBuy: boolean; at: number; rfq: boolean }

type Raw = {
	trades?: { tradeId: string; executionSide: string; tradeExecutionType: string; executedAt: number; positionDelta: { tradeDirection: string; executionPrice: string; executionQuantity: string } }[]
}

/** The last `limit` trades of a perp market, newest first. */
export async function fetchMarketTrades(m: Market, limit = 50): Promise<MarketTrade[]> {
	const url = `${ENDPOINTS.indexer}/api/exchange/derivative/v2/trades?marketId=${m.id}&executionSide=taker&limit=${limit}`
	const res = await fetch(url, { signal: deadline(10_000) })
	if (!res.ok) throw new Error(`Trades failed (${res.status}).`)
	const out: MarketTrade[] = []
	for (const t of ((await res.json()) as Raw).trades ?? []) {
		// The filter is the gateway's; a maker row that slips through would show a trade twice.
		if (t.executionSide !== 'taker') continue
		const d = t.positionDelta
		out.push({
			id: t.tradeId,
			price: humanPrice(m, d.executionPrice),
			quantity: humanQuantity(m, d.executionQuantity),
			isBuy: d.tradeDirection === 'buy' || d.tradeDirection === 'long',
			at: t.executedAt,
			rfq: t.tradeExecutionType === 'synthetic',
		})
	}
	return out.sort((a, b) => b.at - a.at)
}
