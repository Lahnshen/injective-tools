// The arithmetic of /api/stats/network, kept apart from the requests so it can be tested. A "mark" is the chain's two
// running numbers at a moment: the tx_number and the height of the last transaction before it. The difference of two
// marks is exactly the transactions (and, as every block carries transactions, the blocks) between them.

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

/** The running numbers at a moment: n = the last tx_number before it, h = that transaction's height. */
export type Mark = { n: number; h: number }

export const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY
const hourStart = (ms: number) => Math.floor(ms / HOUR) * HOUR
/** 'YYYY-MM-DD' of the UTC day `ms` is in. */
export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The midnights (ms) the last `days` whole days need, newest first: today's, then one per day back. */
export const dayTargets = (now: number, days: number) => Array.from({ length: days + 1 }, (_, i) => dayStart(now) - i * DAY)

/** The hour starts (ms) of the last `hours` whole hours, newest first: this hour's, then one per hour back. */
export const hourTargets = (now: number, hours: number) => Array.from({ length: hours + 1 }, (_, i) => hourStart(now) - i * HOUR)

/**
 * Counts between consecutive marks: the run of `count` periods ending at `end` (exclusive), cut where a mark is missing.
 * In the first minutes of a period its starting mark isn't read yet (network.ts waits for the indexer): the run then
 * ends one period earlier rather than not at all.
 */
function periods(marks: Map<number, Mark>, end: number, step: number, count: number): { start: number; txs: number; blocks: number }[] {
	if (!marks.has(end)) end -= step
	const out: { start: number; txs: number; blocks: number }[] = []
	for (let i = 1; i <= count; i++) {
		const start = end - i * step
		const a = marks.get(start)
		const b = marks.get(start + step)
		if (!a || !b) break
		out.push({ start, txs: b.n - a.n, blocks: b.h - a.h })
	}
	return out.reverse()
}

/** Whole UTC days ending yesterday, oldest first, from the marks at midnights; no gaps (it stops at the first one). */
export const daysFrom = (midnights: Map<number, Mark>, now: number, days: number) =>
	periods(midnights, dayStart(now), DAY, days).map((p) => ({ day: dayKey(p.start), txs: p.txs, blocks: p.blocks }))

/** The last `hours` whole hours, oldest first, from the marks at hour starts; no gaps. */
export const hoursFrom = (hourMarks: Map<number, Mark>, now: number, hours: number) =>
	periods(hourMarks, hourStart(now), HOUR, hours).map((p) => ({ time: p.start, txs: p.txs, blocks: p.blocks }))

/** The running number at `ms`, read off the straight line between the marks of its hour; undefined without both. */
export function nAt(hourMarks: Map<number, Mark>, ms: number): number | undefined {
	const start = hourStart(ms)
	const a = hourMarks.get(start)
	const b = hourMarks.get(start + HOUR)
	if (!a || !b) return
	return a.n + ((b.n - a.n) * (ms - start)) / HOUR
}

/**
 * How many transactions the last 7 days had by this time of day, on average: for each day, from its midnight to the
 * same moment of that day. Undefined until the hourly marks cover all 7.
 */
export function usualFrom(hourMarks: Map<number, Mark>, now: number): number | undefined {
	let sum = 0
	for (let d = 1; d <= 7; d++) {
		const then = now - d * DAY
		const midnight = hourMarks.get(dayStart(then))
		const n = nAt(hourMarks, then)
		if (!midnight || n === undefined) return
		sum += n - midnight.n
	}
	return Math.round(sum / 7)
}
