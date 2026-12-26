// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { fmtRewards, rewardRate, rewardsAt } from './live'

const YEAR_MS = 365 * 86_400_000

describe('live rewards', () => {
	test('a year of counting adds stake × APR', () => {
		const rate = rewardRate([{ amount: 1000, apr: 0.07 }, { amount: 500, apr: 0.05 }])
		expect(rate * YEAR_MS).toBeCloseTo(95, 9)
		expect(rewardsAt({ value: 1.5, at: 0 }, rate, YEAR_MS)).toBeCloseTo(96.5, 9)
	})
	test('a second adds a second’s worth', () => {
		const rate = rewardRate([{ amount: 1240.5, apr: 0.0796 }])
		expect(rewardsAt({ value: 0, at: 0 }, rate, 1000)).toBeCloseTo((1240.5 * 0.0796) / (365 * 86_400), 12)
	})
	test('validators that pay nothing add nothing', () => {
		expect(rewardRate([{ amount: 1000, apr: 0 }, { amount: 1000, apr: Number.NaN }])).toBe(0)
	})
	test('a new read replaces the count: it goes back only by what the estimate ran ahead', () => {
		const rate = rewardRate([{ amount: 1000, apr: 0.1 }])
		const shown = rewardsAt({ value: 1, at: 0 }, rate, 60_000)
		const read = { value: shown - 0.000001, at: 60_000 }
		expect(shown - rewardsAt(read, rate, 60_000)).toBeCloseTo(0.000001, 12)
	})
	test('never counts before the read', () => {
		expect(rewardsAt({ value: 2, at: 5000 }, 1, 1000)).toBe(2)
	})
	test('shown with enough decimals to see them count, cut off rather than rounded up', () => {
		expect(fmtRewards(12.3456789)).toBe('12.345678')
		expect(fmtRewards(0.0010009)).toBe('0.001000')
		expect(fmtRewards(0.00000051)).toBe('0.00000051')
		expect(fmtRewards(3e-9)).toBe('<0.00000001')
		expect(fmtRewards(0)).toBe('0')
	})
})
