// The arithmetic of the charts: ticks, paths, the point under the pointer, thinning. Pure, so it's tested on its own.

/** A point in pixels; `y: null` is a gap (nothing known there). */
export type Point = { x: number; y: number | null }

/** Rounds away the binary noise of a step's multiples (0.30000000000000004 → 0.3). */
const clean = (v: number, step: number) => {
	const digits = Math.max(0, -Math.floor(Math.log10(step)) + 2)
	return Number(v.toFixed(Math.min(20, digits)))
}

/**
 * At most `count` round values that cover min…max (1, 2, 2.5 or 5 times a power of ten apart), the first at or under min
 * and the last at or over max. Equal ends, or ends that differ by nothing but float noise, are widened around the value,
 * so a flat line sits in the middle.
 */
export function niceTicks(min: number, max: number, count: number): number[] {
	if (!Number.isFinite(min) || !Number.isFinite(max)) return []
	if (min > max) [min, max] = [max, min]
	if (max - min <= Math.max(Math.abs(min), Math.abs(max)) * 1e-9) {
		const pad = min === 0 ? 1 : Math.abs(min) * 0.1
		;[min, max] = [min - pad, max + pad]
	}
	count = Math.max(2, Math.floor(count))
	let power = 10 ** Math.floor(Math.log10((max - min) / (count - 1)))
	// A multiple of the step within rounding noise counts as on it.
	const on = (v: number, round: (v: number) => number) => (Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : round(v))
	// From the smallest step that could fit upward: the first whose ticks number at most `count`. Two ticks can't cover a
	// range across 0 with whole steps: then the ends themselves.
	for (let tries = 0; tries < 4; tries++, power *= 10) {
		for (const m of [1, 2, 2.5, 5]) {
			const step = m * power
			const lo = on(min / step, Math.floor)
			const hi = on(max / step, Math.ceil)
			if (hi - lo + 1 <= count) return Array.from({ length: hi - lo + 1 }, (_, i) => clean((lo + i) * step, step))
		}
	}
	return [min, max]
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The steps time ticks may take, in local time: [unit, how many]. */
const TIME_STEPS: [unit: 'hour' | 'day' | 'week' | 'month' | 'year', n: number, ms: number][] = [
	['hour', 1, HOUR],
	['hour', 2, 2 * HOUR],
	['hour', 3, 3 * HOUR],
	['hour', 6, 6 * HOUR],
	['hour', 12, 12 * HOUR],
	['day', 1, DAY],
	['day', 2, 2 * DAY],
	['week', 1, 7 * DAY],
	['week', 2, 14 * DAY],
	['month', 1, 30 * DAY],
	['month', 3, 91 * DAY],
	['month', 6, 182 * DAY],
	['year', 1, 365 * DAY],
	['year', 2, 730 * DAY],
	['year', 5, 1826 * DAY],
]

/** The first moment at or after `t` that's a whole `unit`×`n` in local time. */
function firstTick(t: number, unit: string, n: number): Date {
	const d = new Date(t)
	if (unit === 'hour') {
		d.setMinutes(0, 0, 0)
		while (d.getTime() < t || d.getHours() % n) d.setHours(d.getHours() + 1)
		return d
	}
	d.setHours(0, 0, 0, 0)
	if (unit === 'day') {
		if (d.getTime() < t) d.setDate(d.getDate() + 1)
		// Even days of the month for a 2-day step, so the ticks don't move as the range slides.
		while ((d.getDate() - 1) % n) d.setDate(d.getDate() + 1)
		return d
	}
	if (unit === 'week') {
		if (d.getTime() < t) d.setDate(d.getDate() + 1)
		while (d.getDay() !== 1) d.setDate(d.getDate() + 1)
		return d
	}
	d.setDate(1)
	if (unit === 'month') {
		if (d.getTime() < t) d.setMonth(d.getMonth() + 1)
		while (d.getMonth() % n) d.setMonth(d.getMonth() + 1)
		return d
	}
	d.setMonth(0)
	if (d.getTime() < t) d.setFullYear(d.getFullYear() + 1)
	while (d.getFullYear() % n) d.setFullYear(d.getFullYear() + 1)
	return d
}

function advance(d: Date, unit: string, n: number) {
	if (unit === 'hour') d.setHours(d.getHours() + n)
	else if (unit === 'day') d.setDate(d.getDate() + n)
	else if (unit === 'week') d.setDate(d.getDate() + 7 * n)
	else if (unit === 'month') d.setMonth(d.getMonth() + n)
	else d.setFullYear(d.getFullYear() + n)
}

function timeLabel(d: Date, unit: string): string {
	const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`
	if (unit === 'hour') return d.getHours() === 0 ? day : `${String(d.getHours()).padStart(2, '0')}:00`
	if (unit === 'day' || unit === 'week') return day
	if (unit === 'month') return d.getMonth() === 0 ? String(d.getFullYear()) : MONTHS[d.getMonth()]
	return String(d.getFullYear())
}

/**
 * At most `count` ticks between from and to (ms), on whole local hours, days, weeks, months or years, labelled "14:00",
 * "Dec 24", "Dec" or "2026" (midnight among hours shows its day, January among months its year).
 */
export function timeTicks(from: number, to: number, count: number): { t: number; label: string }[] {
	if (!(to > from) || count < 1) return []
	for (const [unit, n, ms] of TIME_STEPS) {
		// A quick bound first, so short steps over long ranges aren't walked through.
		if ((to - from) / ms > count + 1) continue
		const ticks: { t: number; label: string }[] = []
		for (const d = firstTick(from, unit, n); d.getTime() <= to; advance(d, unit, n)) {
			ticks.push({ t: d.getTime(), label: timeLabel(d, unit) })
			if (ticks.length > count) break
		}
		if (ticks.length <= count) return ticks
	}
	return []
}

/** The usual distance between neighbouring times (their median), 0 under two. */
export function stepOf(times: number[]): number {
	if (times.length < 2) return 0
	const steps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
	return steps[steps.length >> 1]
}

/** The runs of points between gaps. */
function runs(points: Point[]): { x: number; y: number }[][] {
	const out: { x: number; y: number }[][] = []
	let run: { x: number; y: number }[] = []
	for (const p of points) {
		if (p.y === null || !Number.isFinite(p.y)) {
			if (run.length) out.push(run)
			run = []
		} else run.push({ x: p.x, y: p.y })
	}
	if (run.length) out.push(run)
	return out
}

const r = (v: number) => Math.round(v * 100) / 100

/**
 * The path through one run of points, smoothed so it never overshoots them (monotone cubic, as Fritsch–Carlson: a peak
 * stays the highest point, a flat stretch stays flat). Starts with its M.
 */
export function monotone(run: { x: number; y: number }[]): string {
	const n = run.length
	if (n < 3) return `M${r(run[0].x)},${r(run[0].y)}` + (n === 2 ? `L${r(run[1].x)},${r(run[1].y)}` : '')
	const dx = run.slice(1).map((p, i) => p.x - run[i].x)
	const slope = run.slice(1).map((p, i) => (dx[i] ? (p.y - run[i].y) / dx[i] : 0))
	// The tangent at each point: 0 at a turn, else the harmonic mean of the slopes beside it (which can't overshoot).
	const m = run.map((_, i) => {
		if (i === 0) return slope[0]
		if (i === n - 1) return slope[n - 2]
		const [a, b] = [slope[i - 1], slope[i]]
		if (a * b <= 0) return 0
		const [wa, wb] = [2 * dx[i] + dx[i - 1], dx[i] + 2 * dx[i - 1]]
		return (wa + wb) / (wa / a + wb / b)
	})
	let d = `M${r(run[0].x)},${r(run[0].y)}`
	for (let i = 0; i < n - 1; i++) {
		const h = dx[i] / 3
		d += `C${r(run[i].x + h)},${r(run[i].y + m[i] * h)},${r(run[i + 1].x - h)},${r(run[i + 1].y - m[i + 1] * h)},${r(run[i + 1].x)},${r(run[i + 1].y)}`
	}
	return d
}

function straight(run: { x: number; y: number }[]): string {
	return run.map((p, i) => `${i ? 'L' : 'M'}${r(p.x)},${r(p.y)}`).join('')
}

/**
 * A line through the points, broken where y is null. A point alone between gaps is a zero-length segment, so a round cap
 * shows it as a dot.
 */
export function linePath(points: Point[], smooth = false): string {
	return runs(points)
		.map((run) => (run.length === 1 ? `M${r(run[0].x)},${r(run[0].y)}h0` : smooth ? monotone(run) : straight(run)))
		.join('')
}

/** The area under linePath down to `base` (a y in pixels), one closed shape per run between gaps. */
export function areaPath(points: Point[], base: number, smooth = false): string {
	return runs(points)
		.filter((run) => run.length > 1)
		.map((run) => `${smooth ? monotone(run) : straight(run)}L${r(run[run.length - 1].x)},${r(base)}L${r(run[0].x)},${r(base)}Z`)
		.join('')
}

/** The index of the value in `times` (ascending) closest to x; -1 when empty. */
export function nearest(times: number[], x: number): number {
	if (!times.length) return -1
	let [lo, hi] = [0, times.length - 1]
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1
		if (times[mid] <= x) lo = mid
		else hi = mid
	}
	return Math.abs(times[hi] - x) < Math.abs(times[lo] - x) ? hi : lo
}

/** The last known value over the first known one, as a fraction (0.05 is up 5%); undefined under two or from 0. */
export function change(values: (number | null | undefined)[]): number | undefined {
	const known = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
	if (known.length < 2 || known[0] === 0) return undefined
	return (known[known.length - 1] - known[0]) / Math.abs(known[0])
}

/**
 * At most `max` of the points, keeping the shape (largest-triangle-three-buckets): the first, the last, and from each
 * bucket between them the point that makes the largest triangle with its neighbours. A bucket of gaps keeps one gap, so
 * a line stays broken where it was. The points keep their other fields, so callers can carry an index along.
 */
export function thin<T extends Point>(points: T[], max: number): T[] {
	if (points.length <= max || max < 3) return points.slice()
	const out: T[] = [points[0]]
	const size = (points.length - 2) / (max - 2)
	let prev = points[0]
	for (let b = 0; b < max - 2; b++) {
		const start = Math.floor(b * size) + 1
		const end = Math.min(points.length - 1, Math.floor((b + 1) * size) + 1)
		// The next bucket's average: the third corner of the triangle.
		const nextEnd = Math.min(points.length, Math.floor((b + 2) * size) + 1)
		let [ax, ay, an] = [0, 0, 0]
		for (let i = end; i < nextEnd; i++)
			if (points[i].y !== null) {
				ax += points[i].x
				ay += points[i].y!
				an++
			}
		if (!an) [ax, ay, an] = [points[Math.min(end, points.length - 1)].x, prev.y ?? 0, 1]
		ax /= an
		ay /= an
		let best: T | undefined
		let area = -1
		for (let i = start; i < end; i++) {
			const p = points[i]
			if (p.y === null) continue
			// After a gap there's no triangle: the bucket's first value starts the line again.
			if (prev.y === null) {
				best = p
				break
			}
			const a = Math.abs((prev.x - ax) * (p.y - prev.y) - (prev.x - p.x) * (ay - prev.y))
			if (a > area) [area, best] = [a, p]
		}
		// A bucket of gaps keeps one of them.
		best ??= points[start]
		out.push(best)
		prev = best
	}
	out.push(points[points.length - 1])
	return out
}

/** Each part's share of the whole (negatives count as 0); all 0 when there's nothing. */
export function share(parts: number[]): number[] {
	const clamped = parts.map((p) => (Number.isFinite(p) && p > 0 ? p : 0))
	const total = clamped.reduce((a, b) => a + b, 0)
	return clamped.map((p) => (total ? p / total : 0))
}
