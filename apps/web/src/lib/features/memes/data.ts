// Fetchers for /api/memes (display helpers are in text.ts).
import { apiGet } from '$lib/api'
import type { CandleInterval, ListPhase, ListSort, ListSource, MemeCandle, MemeHolders, MemeLaunch, MemeLaunchDetail, MemeRecentTrade } from './types'

export type LaunchPage = { items: MemeLaunch[]; cursor: string | null }

export function loadLaunches(opts: { source: ListSource; sort: ListSort; phase?: ListPhase; q: string; limit: number; cursor?: string | null }, signal?: AbortSignal) {
	const q = new URLSearchParams({ source: opts.source, sort: opts.sort, limit: String(opts.limit) })
	if (opts.phase) q.set('phase', opts.phase)
	if (opts.q.trim()) q.set('q', opts.q.trim())
	if (opts.cursor) q.set('cursor', opts.cursor)
	return apiGet<LaunchPage>(`/memes/launches?${q}`, { signal })
}

export const loadLaunch = (id: string) => apiGet<MemeLaunchDetail>(`/memes/launch/${encodeURIComponent(id)}`)

export const loadCandles = (id: string, interval: CandleInterval, limit = 300) =>
	apiGet<MemeCandle[]>(`/memes/launch/${encodeURIComponent(id)}/candles?interval=${interval}&limit=${limit}`)

export const loadHolders = (id: string, signal?: AbortSignal) => apiGet<MemeHolders>(`/memes/launch/${encodeURIComponent(id)}/holders`, { signal })

export const loadRecentTrades = (limit: number, signal?: AbortSignal) => apiGet<MemeRecentTrade[]>(`/memes/trades?limit=${limit}`, { signal })
