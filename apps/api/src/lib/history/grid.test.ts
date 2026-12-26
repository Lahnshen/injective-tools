import { describe, expect, test } from 'bun:test'
import { clean, grid, inQuote, plausible, RANGES, resample, type Point } from './grid'

const H = 3600_000

describe('grid', () => {
	test('each range has its number of points, a whole step apart, the last at most one step old', () => {
		const now = Date.UTC(2026, 11, 25, 13, 47, 12)
		for (const [range, { stepMs, points }] of Object.entries(RANGES)) {
			const times = grid(range as keyof typeof RANGES, now)
			expect(times.length).toBe(points)
			expect(times.every((t) => t % stepMs === 0)).toBe(true)
			expect(times.slice(1).every((t, i) => t - times[i] === stepMs)).toBe(true)
			expect(now - times.at(-1)!).toBeLessThan(stepMs)
			expect(now - times.at(-1)!).toBeGreaterThanOrEqual(0)
		}
	})

	test('the same grid for every caller within a step', () => {
		const a = grid('1d', Date.UTC(2026, 11, 25, 13, 30, 0))
		expect(grid('1d', Date.UTC(2026, 11, 25, 13, 59, 59))).toEqual(a)
		expect(a.at(-1)).toBe(Date.UTC(2026, 11, 25, 13, 30))
		expect(grid('1d', Date.UTC(2026, 11, 25, 14, 0, 0)).at(-1)).toBe(Date.UTC(2026, 11, 25, 14, 0))
	})

	test('counts of the brief', () => {
		expect([RANGES['1d'].points, RANGES['7d'].points, RANGES['30d'].points, RANGES['90d'].points, RANGES['1y'].points]).toEqual([49, 85, 91, 91, 122])
		expect(RANGES['1y'].stepMs).toBe(72 * H)
	})
})

describe('resample', () => {
	const times = [0, 10, 20, 30, 40]

	test('null before the first point, carried forward over gaps and after the last', () => {
		expect(resample([[10, 1], [12, 2], [31, 3]], times)).toEqual([null, 1, 2, 2, 3])
	})

	test('the last point at or before each time wins', () => {
		expect(resample([[20, 5], [20, 6], [0, 1]].sort((a, b) => a[0] - b[0]) as Point[], times)).toEqual([1, 1, 6, 6, 6])
	})

	test('a point just after a time counts for it within the slack', () => {
		expect(resample([[11, 1], [24, 2], [36, 3]], times, 5)).toEqual([null, 1, 2, 2, 3])
	})

	test('no points: all null', () => {
		expect(resample([], times)).toEqual([null, null, null, null, null])
	})
})

describe('plausible', () => {
	test('within 25 % of the app price', () => {
		expect(plausible(1.25, 1)).toBe(true)
		expect(plausible(0.75, 1)).toBe(true)
		expect(plausible(1.26, 1)).toBe(false)
		expect(plausible(0.74, 1)).toBe(false)
	})

	test('nothing to compare: not taken', () => {
		expect(plausible(undefined, 1)).toBe(false)
		expect(plausible(1, undefined)).toBe(false)
		expect(plausible(0, 0)).toBe(false)
		expect(plausible(Number.NaN, 1)).toBe(false)
	})
})

describe('clean', () => {
	test('sorts and drops prices that are not positive and finite', () => {
		expect(clean([[3, 1], [1, 2], [2, Number.NaN], [4, 0], [5, -1], [0, Infinity]])).toEqual([[1, 2], [3, 1]])
	})
})

describe('inQuote', () => {
	test('price in the quote × the quote at each time, both carried forward', () => {
		const inj: Point[] = [[0, 10], [10, 20], [20, 30]]
		// The market last traded at 5: it keeps its price in INJ and follows INJ after.
		expect(inQuote([[5, 2]], inj)).toEqual([[5, 20], [10, 40], [20, 60]])
	})

	test('a trade before the quote is known holds from the quote\'s first price on', () => {
		expect(inQuote([[-100, 2], [15, 3]], [[0, 10], [10, 20]])).toEqual([[0, 20], [10, 40], [15, 60]])
	})

	test('no quote history: nothing', () => {
		expect(inQuote([[0, 1]], [])).toEqual([])
	})
})
