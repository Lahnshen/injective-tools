// Past USD prices of tokens, from the app's API (GET /api/tokens/history): what the chart and the token cards draw.
import { apiGet } from '$lib/api'
import { USDC_DENOM } from '$lib/injective/config'
import type { Token } from '$lib/tokens/types'

export type Range = '1d' | '7d' | '30d' | '90d' | '1y'
export const RANGES: { value: Range; label: string }[] = [
	{ value: '1d', label: '1D' },
	{ value: '7d', label: '7D' },
	{ value: '30d', label: '30D' },
	{ value: '90d', label: '90D' },
	{ value: '1y', label: '1Y' },
]

/** `prices[denom]` lines up with `times` (ms, oldest first), USD per whole token; a denom without a history is absent. */
export type History = { range: Range; times: number[]; prices: Record<string, (number | null)[]> }

export const loadHistory = (denoms: string[], range: Range, signal?: AbortSignal) =>
	apiGet<History>(`/tokens/history?denoms=${denoms.map(encodeURIComponent).join(',')}&range=${range}`, { signal })

const STABLES = new Set(['USDT', 'USDC', 'USDC.e', 'USDCet', 'USDCnb', 'USDe', 'DAI'])

/** A listed dollar stablecoin: its own chart says nothing, and as a pair's second token it counts as $1. */
export const isDollar = (t: Token) => t.denom === USDC_DENOM || (t.verified && STABLES.has(t.symbol))
