// Past prices for the portfolio (GET /api/tokens/history): net worth over a range, and each token's 24 h change and week.
import { apiGet } from '$lib/api'
import type { PriceHistory } from './history'

export type Range = '1d' | '7d' | '30d' | '90d' | '1y'

/** The most denoms one request may ask for (the API's limit). */
export const MAX_DENOMS = 80

/** USD per whole token at each time of the range; a denom without a history is absent. */
export const loadHistory = (denoms: string[], range: Range, signal?: AbortSignal) =>
	apiGet<PriceHistory & { range: Range }>(`/tokens/history?denoms=${denoms.slice(0, MAX_DENOMS).map(encodeURIComponent).join(',')}&range=${range}`, { signal })
