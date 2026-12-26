// The account's funding payments, from the indexer's REST gateway (the same data as sdk-ts's
// IndexerGrpcDerivativesApi.fetchFundingPayments, without loading it).
import { humanQuote, type BigNumber } from '$lib/features/trade/math'
import type { Market } from '$lib/features/trade/markets'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'

/** One payment: positive was received, negative paid. `amount` is in the market's quote token (human). */
export type FundingPayment = { market: Market; amount: BigNumber; at: number }

type Raw = { payments?: { marketId: string; amount: string; timestamp: number }[] }

async function paymentsOf(subaccountId: string, limit: number) {
	const res = await fetch(`${ENDPOINTS.indexer}/api/exchange/derivative/v1/fundingPayments?subaccountId=${subaccountId}&limit=${limit}`, { signal: deadline(12_000) })
	if (!res.ok) throw new Error(`Funding payments failed (${res.status}).`)
	return ((await res.json()) as Raw).payments ?? []
}

/** The last payments of these subaccounts, newest first. Payments on markets not in `markets` are left out. */
export async function fetchFundingPayments(subaccountIds: string[], markets: Map<string, Market>, limit = 50): Promise<FundingPayment[]> {
	const payments = (await Promise.all(subaccountIds.map((id) => paymentsOf(id, limit)))).flat()
	const out: FundingPayment[] = []
	for (const p of payments) {
		const market = markets.get(p.marketId)
		if (market) out.push({ market, amount: humanQuote(market, p.amount), at: p.timestamp })
	}
	return out.sort((a, b) => b.at - a.at).slice(0, limit)
}
