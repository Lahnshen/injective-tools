// OHLC candles from trades (runup has no candle API). Each candle opens at the previous close, like sprout's and most
// DEX charts, so the chart has no gaps in price; intervals without trades are left out.
import { fromBase } from './num'
import { CANDLE_INTERVALS, type CandleInterval, type MemeCandle } from './types'

/** A trade's price (quote per token, decimal string), quote volume (base units) and time (unix s). */
export type PricePoint = { time: number; price: string; volume: bigint }

export function buildCandles(points: PricePoint[], interval: CandleInterval, limit: number, volumeDecimals: number): MemeCandle[] {
	const step = CANDLE_INTERVALS[interval]
	type Acc = { time: number; open: string; high: string; low: string; close: string; volume: bigint }
	const out: Acc[] = []
	let prev: Acc | undefined
	for (const p of [...points].sort((a, b) => a.time - b.time)) {
		const bucket = Math.floor(p.time / step) * step
		const n = Number(p.price)
		if (prev && prev.time === bucket) {
			if (n > Number(prev.high)) prev.high = p.price
			if (n < Number(prev.low)) prev.low = p.price
			prev.close = p.price
			prev.volume += p.volume
			continue
		}
		const open = prev?.close ?? p.price
		const c: Acc = { time: bucket, open, high: p.price, low: p.price, close: p.price, volume: p.volume }
		if (Number(open) > n) c.high = open
		if (Number(open) < n) c.low = open
		out.push(c)
		prev = c
	}
	return out.slice(-limit).map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: fromBase(c.volume, volumeDecimals) }))
}
