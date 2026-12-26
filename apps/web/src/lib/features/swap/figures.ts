// The swap page's numbers that aren't amounts to sign: the chart's turned-round candles and divided histories, how far the
// best route leads the next, and how much of the quote's life is left.
import type { Candle } from '$lib/components/Chart.svelte'

/**
 * A market's candles the other way round (USDC per INJ → INJ per USDC): each price becomes 1/x, so the high comes from
 * the low and the low from the high. A candle with a price of 0 has no inverse and is left out.
 */
export function invertCandles(candles: Candle[]): Candle[] {
	return candles
		.filter((c) => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0)
		.map((c) => ({ ...c, open: 1 / c.open, high: 1 / c.low, low: 1 / c.high, close: 1 / c.close }))
}

/**
 * One token's USD history over another's, point by point: the pair's price. A gap where either is unknown or the second is
 * 0. Rounded to 8 significant digits: a launchpad coin priced in INJ divides to the same number with float noise in the last
 * digits, which should draw as the flat line it is.
 */
export function divideSeries(a: (number | null)[] | undefined, b: (number | null)[] | undefined): (number | null)[] {
	if (!a || !b) return []
	return a.map((x, i) => {
		const y = b[i]
		return x === null || y === null || y === undefined || !(y > 0) ? null : Number((x / y).toPrecision(8))
	})
}

/** How much more the best route pays than the next one, as a fraction (0.0042 = 0.42 % more). 0 when the next pays nothing. */
export function leadOver(best: bigint, next: bigint): number {
	if (next <= 0n || best <= next) return 0
	// Millionths, in integers: the amounts may be far beyond what a float holds exactly.
	return Number(((best - next) * 1_000_000n) / next) / 1_000_000
}

/** Below this the lead isn't worth a line: the routes pay the same, near enough. */
export const LEAD_SHOWN = 0.0005

/** The share of the time to the next refresh that is still left (1 just after a quote came, 0 when it is due), for the ring. */
export function ringLeft(at: number, now: number, period: number): number {
	if (period <= 0) return 0
	return Math.min(1, Math.max(0, 1 - (now - at) / period))
}
