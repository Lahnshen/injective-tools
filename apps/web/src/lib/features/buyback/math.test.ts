// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { countdown, expectedReturn, progress, roundReturn } from './math'

describe('countdown', () => {
	test('days, hours and minutes; minutes and seconds in the last hour', () => {
		expect(countdown(((2 * 24 + 4) * 60 + 12) * 60_000 + 59_000)).toBe('2d 4h 12m')
		expect(countdown((3 * 60 + 5) * 60_000)).toBe('3h 5m')
		expect(countdown(12 * 60_000 + 30_000)).toBe('12m 30s')
		expect(countdown(9_000)).toBe('9s')
		expect(countdown(-5)).toBe('0s')
	})
})

describe('progress', () => {
	const [start, end] = ['2026-12-16T00:00:00Z', '2026-12-26T00:00:00Z']
	test('how far through the window', () => {
		expect(progress(start, end, Date.parse('2026-12-21T00:00:00Z'))).toBeCloseTo(0.5)
		expect(progress(start, end, Date.parse('2026-12-01T00:00:00Z'))).toBe(0)
		expect(progress(start, end, Date.parse('2027-01-01T00:00:00Z'))).toBe(1)
	})
})

const round = (over = {}) => ({ totalCommitted: '8850000000000000000000', basketUsd: 53654.98, injPriceUsd: 5.27, ...over })

describe('expectedReturn', () => {
	test('basket over the committed INJ at today’s price, less 1', () => {
		expect(expectedReturn(round())).toBeCloseTo(53654.98 / (8850 * 5.27) - 1)
	})
	test('unknown without a price, a basket or commits', () => {
		expect(expectedReturn(round({ injPriceUsd: null }))).toBeUndefined()
		expect(expectedReturn(round({ basketUsd: null }))).toBeUndefined()
		expect(expectedReturn(round({ totalCommitted: '0' }))).toBeUndefined()
	})
})

describe('roundReturn', () => {
	test('basket over the bid, both at the auction', () => {
		expect(roundReturn({ basketUsd: 51119.8, winningBidUsd: 44332.94 })).toBeCloseTo(0.1531, 3)
		expect(roundReturn({ basketUsd: null, winningBidUsd: 1 })).toBeUndefined()
		expect(roundReturn({ basketUsd: 5, winningBidUsd: null })).toBeUndefined()
	})
})
