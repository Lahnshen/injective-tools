// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { divideSeries, invertCandles, leadOver, ringLeft } from './figures'

describe('invertCandles', () => {
	test('turns each price round and swaps high and low', () => {
		const [c] = invertCandles([{ time: 1, open: 4, high: 5, low: 2, close: 4, volume: 9 }])
		expect(c).toEqual({ time: 1, open: 0.25, high: 0.5, low: 0.2, close: 0.25, volume: 9 })
		expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close))
		expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close))
	})
	test('leaves out a candle with a zero price', () => {
		expect(invertCandles([{ time: 1, open: 0, high: 1, low: 0, close: 1 }])).toEqual([])
	})
})

describe('divideSeries', () => {
	test('divides point by point, with gaps where either is unknown', () => {
		expect(divideSeries([10, 20, null, 8], [2, null, 4, 0])).toEqual([5, null, null, null])
	})
	test('rounds away float noise, so a flat pair is flat', () => {
		const [a, b] = [divideSeries([5.27], [3.5787e-6]), divideSeries([5.27 * (1 + 1e-13)], [3.5787e-6])]
		expect(a).toEqual(b)
	})
	test('is empty without both histories', () => {
		expect(divideSeries([1], undefined)).toEqual([])
	})
})

describe('leadOver', () => {
	test('says how much more the best pays than the next', () => {
		expect(leadOver(10_042n, 10_000n)).toBeCloseTo(0.0042)
	})
	test('works on amounts beyond a float', () => {
		expect(leadOver(1_005_000_000_000_000_000_000n, 1_000_000_000_000_000_000_000n)).toBeCloseTo(0.005)
	})
	test('is 0 when equal, behind or the next pays nothing', () => {
		expect(leadOver(5n, 5n)).toBe(0)
		expect(leadOver(4n, 5n)).toBe(0)
		expect(leadOver(5n, 0n)).toBe(0)
	})
})

describe('ringLeft', () => {
	test('empties over the period', () => {
		expect(ringLeft(1000, 1000, 15_000)).toBe(1)
		expect(ringLeft(1000, 8500, 15_000)).toBeCloseTo(0.5)
		expect(ringLeft(1000, 16_000, 15_000)).toBe(0)
	})
	test('stays within 0 and 1', () => {
		expect(ringLeft(1000, 99_000, 15_000)).toBe(0)
		expect(ringLeft(5000, 1000, 15_000)).toBe(1)
	})
})
