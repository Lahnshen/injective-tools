// The time grid of a price history and how a source's points are laid onto it. Every token's history of a range shares
// the same grid (whole multiples of the step, UTC), so the web app can add them up and the cache can hold them per token.

export const RANGES = {
	'1d': { stepMs: 30 * 60_000, points: 49, ttlMs: 5 * 60_000 },
	'7d': { stepMs: 2 * 3600_000, points: 85, ttlMs: 15 * 60_000 },
	'30d': { stepMs: 8 * 3600_000, points: 91, ttlMs: 3600_000 },
	'90d': { stepMs: 24 * 3600_000, points: 91, ttlMs: 3 * 3600_000 },
	'1y': { stepMs: 3 * 24 * 3600_000, points: 122, ttlMs: 3 * 3600_000 },
} as const
export type Range = keyof typeof RANGES

export const isRange = (value: string | undefined): value is Range => value !== undefined && Object.hasOwn(RANGES, value)

/** A price at a time: [ms, USD per whole token]. Lists of them are sorted oldest first. */
export type Point = [number, number]

/** The range's times (ms), oldest first; the last is the latest whole step, so at most one step old. */
export function grid(range: Range, now = Date.now()): number[] {
	const { stepMs, points } = RANGES[range]
	const last = Math.floor(now / stepMs) * stepMs
	return Array.from({ length: points }, (_, i) => last - (points - 1 - i) * stepMs)
}

/**
 * The price at each of `times`: the last point at or before it, carried forward over gaps, and null before the first
 * point. A point up to `slackMs` after a time still counts for it: sources answer a few minutes either side of the time
 * asked (DefiLlama), or stamp a candle with its close, which for the last step can be just after the grid time.
 */
export function resample(points: readonly Point[], times: readonly number[], slackMs = 0): (number | null)[] {
	const out: (number | null)[] = []
	let i = 0
	let price: number | null = null
	for (const t of times) {
		while (i < points.length && points[i][0] <= t + slackMs) price = points[i++][1]
		out.push(price)
	}
	return out
}

/** How far a history's latest price may be from the app's own price now before the history is taken for another coin's. */
const MAX_DRIFT = 0.25

/** Whether a source's latest price backs it up as this token's history: within MAX_DRIFT of the app's price. */
export function plausible(latest: number | undefined, appPrice: number | undefined): boolean {
	if (!latest || !appPrice || !(latest > 0) || !(appPrice > 0)) return false
	return Math.abs(latest - appPrice) <= MAX_DRIFT * appPrice
}

/** `points` sorted oldest first, without the ones that aren't a positive finite price. */
export function clean(points: Point[]): Point[] {
	return points.filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0).sort((a, b) => a[0] - b[0])
}

/**
 * `points` (prices in a quote token) in USD: at each time either list has a point, the token's price then × the quote's
 * USD price then, both carried forward. So a market quoted in INJ that hasn't traded for a while still moves with INJ.
 */
export function inQuote(points: readonly Point[], quoteUsd: readonly Point[]): Point[] {
	const times = [...new Set([...points, ...quoteUsd].map(([t]) => t))].sort((a, b) => a - b)
	const prices = resample(points, times)
	const rates = resample(quoteUsd, times)
	const out: Point[] = []
	times.forEach((t, i) => {
		const price = prices[i]
		const rate = rates[i]
		if (price !== null && rate !== null) out.push([t, price * rate])
	})
	return out
}
