// Price candles from the indexer's chronos API (spot and derivative markets alike; prices are already human).
import type { Candle, UTCTimestamp } from '$lib/components/Chart.svelte'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'

/** The chart's timeframes; `value` is chronos's resolution in minutes. */
export const RESOLUTIONS = [
	{ label: '1m', value: '1' },
	{ label: '5m', value: '5' },
	{ label: '15m', value: '15' },
	{ label: '1h', value: '60' },
	{ label: '4h', value: '240' },
	{ label: '1d', value: '1440' },
]

/** `v`: what traded in each candle, in the quote token. */
type History = { marketID: string; t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v?: number[] }

/** The last `count` candles of a market at one of RESOLUTIONS, oldest first. */
export async function fetchCandles(marketId: string, resolution: string, count = 300): Promise<Candle[]> {
	const to = Math.floor(Date.now() / 1000)
	const res = await fetch(`${ENDPOINTS.indexer}/api/chronos/v1/market/history?marketIDs=${marketId}&resolution=${resolution}&countback=${count}&to=${to}`, { signal: deadline(12_000) })
	if (!res.ok) throw new Error(`Price history failed (${res.status}).`)
	const [history] = (await res.json()) as History[]
	if (!history?.t?.length) return []
	// lightweight-charts needs unique, ascending times.
	const byTime = new Map<number, Candle>()
	history.t.forEach((t, i) => {
		const volume = history.v?.[i]
		byTime.set(t, { time: t as UTCTimestamp, open: history.o[i], high: history.h[i], low: history.l[i], close: history.c[i], ...(Number.isFinite(volume) && { volume }) })
	})
	return [...byTime.values()].sort((a, b) => (a.time as number) - (b.time as number))
}
