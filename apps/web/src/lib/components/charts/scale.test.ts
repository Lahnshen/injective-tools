// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { areaPath, change, linePath, monotone, nearest, niceTicks, share, stepOf, thin, timeTicks } from './scale'

describe('niceTicks', () => {
	test('round steps that cover the range, at most count', () => {
		expect(niceTicks(0, 100, 4)).toEqual([0, 50, 100])
		expect(niceTicks(3, 97, 5)).toEqual([0, 25, 50, 75, 100])
		expect(niceTicks(0.1, 0.33, 4)).toEqual([0.1, 0.2, 0.3, 0.4])
		expect(niceTicks(1234, 5678, 4)).toEqual([0, 2000, 4000, 6000])
	})
	test('negative values', () => {
		expect(niceTicks(-40, 60, 4)).toEqual([-50, 0, 50, 100])
		expect(niceTicks(-0.7, -0.2, 4)).toEqual([-0.8, -0.6, -0.4, -0.2])
	})
	test('never more than count', () => {
		for (const [a, b] of [[0, 1], [0.001, 0.0093], [17, 1e9], [-3, 3], [99.5, 100.5]])
			for (const n of [2, 3, 4, 5]) {
				const t = niceTicks(a, b, n)
				expect(t.length).toBeLessThanOrEqual(n)
				expect(t[0]).toBeLessThanOrEqual(a)
				expect(t.at(-1)).toBeGreaterThanOrEqual(b)
			}
	})
	test('equal ends are widened around the value, no float noise', () => {
		const t = niceTicks(5, 5, 4)
		expect(t[0]).toBeLessThan(5)
		expect(t.at(-1)).toBeGreaterThan(5)
		expect(niceTicks(0, 0, 4)).toEqual([-1, 0, 1])
		const noisy = niceTicks(1.4725, 1.4725 * (1 + 2e-15), 4)
		expect(new Set(noisy).size).toBe(noisy.length)
		expect(noisy[0]).toBeLessThan(1.4725)
		expect(niceTicks(0.1, 0.3, 3)).toEqual([0.1, 0.2, 0.3])
	})
})

describe('timeTicks', () => {
	const at = (...a: number[]) => new Date(a[0], a[1], a[2] ?? 1, a[3] ?? 0).getTime()
	test('whole hours over a day, midnight shows its day', () => {
		const t = timeTicks(at(2026, 11, 24, 10), at(2026, 11, 25, 9), 6)
		expect(t.length).toBeLessThanOrEqual(6)
		expect(t.map((x) => x.label)).toEqual(['12:00', '18:00', 'Dec 25', '06:00'])
	})
	test('days over a month', () => {
		const t = timeTicks(at(2026, 10, 25), at(2026, 11, 25), 5)
		expect(t.length).toBeLessThanOrEqual(5)
		for (const x of t) expect(x.label).toMatch(/^(Nov|Dec) \d+$/)
		for (const x of t) expect(new Date(x.t).getHours()).toBe(0)
	})
	test('months over a year, January shows its year', () => {
		const t = timeTicks(at(2025, 11, 25), at(2026, 11, 25), 5)
		expect(t.map((x) => x.label)).toEqual(['2026', 'Apr', 'Jul', 'Oct'])
	})
	test('years over a long range', () => {
		const t = timeTicks(at(2019, 5), at(2026, 5), 4)
		expect(t.map((x) => x.label)).toEqual(['2020', '2022', '2024', '2026'])
	})
	test('nothing for an empty range', () => {
		expect(timeTicks(5, 5, 4)).toEqual([])
	})
})

describe('paths', () => {
	test('a straight line, broken at null', () => {
		expect(linePath([{ x: 0, y: 10 }, { x: 5, y: 20 }, { x: 10, y: null }, { x: 15, y: 1 }, { x: 20, y: 2 }])).toBe('M0,10L5,20M15,1L20,2')
	})
	test('a point alone between gaps is a dot', () => {
		expect(linePath([{ x: 0, y: null }, { x: 5, y: 3 }, { x: 10, y: null }])).toBe('M5,3h0')
	})
	test('the area closes on the base, one shape per run, none for a lone point', () => {
		expect(areaPath([{ x: 0, y: 10 }, { x: 5, y: 20 }, { x: 10, y: null }, { x: 15, y: 1 }], 50)).toBe('M0,10L5,20L5,50L0,50Z')
	})
	test('monotone never overshoots: a peak stays the highest point, a flat run stays flat', () => {
		const d = monotone([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }, { x: 30, y: 0 }, { x: 40, y: 0 }])
		const ys = [...d.matchAll(/-?[\d.]+,(-?[\d.]+)/g)].map((m) => Number(m[1]))
		expect(Math.max(...ys)).toBe(10)
		expect(Math.min(...ys)).toBe(0)
		// The control points of the flat stretch sit on it.
		expect(d.endsWith('C23.33,0,26.67,0,30,0C33.33,0,36.67,0,40,0')).toBe(true)
	})
})

describe('nearest', () => {
	test('the closest index, -1 when empty', () => {
		const t = [0, 10, 20, 30]
		expect(nearest(t, -5)).toBe(0)
		expect(nearest(t, 14)).toBe(1)
		expect(nearest(t, 16)).toBe(2)
		expect(nearest(t, 99)).toBe(3)
		expect(nearest([], 1)).toBe(-1)
		expect(nearest([7], 1)).toBe(0)
	})
})

describe('change', () => {
	test('last known over first known', () => {
		expect(change([null, 100, 120, null])).toBeCloseTo(0.2)
		expect(change([200, 150])).toBeCloseTo(-0.25)
		expect(change([-100, -50])).toBeCloseTo(0.5)
	})
	test('undefined under two values or from 0', () => {
		expect(change([5])).toBeUndefined()
		expect(change([null, 3, null])).toBeUndefined()
		expect(change([0, 4])).toBeUndefined()
	})
})

describe('stepOf', () => {
	test('the median distance', () => {
		expect(stepOf([0, 10, 20, 25, 35])).toBe(10)
		expect(stepOf([1])).toBe(0)
	})
})

describe('thin', () => {
	const wave = Array.from({ length: 2000 }, (_, i) => ({ x: i, y: Math.sin(i / 50) * 100 + (i === 1234 ? 500 : 0), i }))
	test('at most max points, the ends kept, in order, other fields carried', () => {
		const t = thin(wave, 300)
		expect(t.length).toBe(300)
		expect(t[0].i).toBe(0)
		expect(t.at(-1).i).toBe(1999)
		for (let k = 1; k < t.length; k++) expect(t[k].x).toBeGreaterThan(t[k - 1].x)
	})
	test('keeps a spike', () => {
		expect(thin(wave, 100).some((p) => p.i === 1234)).toBe(true)
	})
	test('keeps a gap', () => {
		const gappy = wave.map((p) => (p.i >= 900 && p.i < 1100 ? { ...p, y: null } : p))
		const t = thin(gappy, 200)
		expect(t.some((p) => p.y === null)).toBe(true)
		expect(t.filter((p) => p.y !== null).every((p) => p.i < 900 || p.i >= 1100)).toBe(true)
	})
	test('fewer points than max come back as they are', () => {
		expect(thin(wave.slice(0, 50), 100).length).toBe(50)
	})
})

describe('share', () => {
	test('fractions of the total, negatives as 0', () => {
		expect(share([1, 3])).toEqual([0.25, 0.75])
		expect(share([2, -1, 2])).toEqual([0.5, 0, 0.5])
		expect(share([0, 0])).toEqual([0, 0])
	})
})
