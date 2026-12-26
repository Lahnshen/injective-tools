// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { changeOf, dayStart, lastDays, period, rangeOf, weekChange } from './ranges'

const days = Array.from({ length: 730 }, (_, i) => i)

describe('ranges', () => {
	test('from the URL, 90 days by default', () => {
		expect(rangeOf('1y')).toBe('1y')
		expect(rangeOf(null)).toBe('90d')
		expect(rangeOf('nonsense')).toBe('90d')
	})
	test('the last days of a series', () => {
		expect(lastDays(days, '30d')).toEqual(days.slice(-30))
		expect(lastDays(days, '1y').length).toBe(365)
		expect(lastDays(days, 'all').length).toBe(730)
		expect(lastDays(days.slice(0, 20), '30d').length).toBe(20)
	})
	test('in words', () => {
		expect(period(30)).toBe('30 days')
		expect(period(365)).toBe('1 year')
		expect(period(730)).toBe('2 years')
	})
	test('a day starts at midnight UTC', () => expect(dayStart('2026-12-24')).toBe(Date.UTC(2026, 11, 24)))
	test('the last week against the first', () => {
		expect(weekChange([...Array(7).fill(100), ...Array(7).fill(150)])).toBeCloseTo(0.5)
		expect(weekChange([...Array(7).fill(100), 1, 2, 3, ...Array(7).fill(50)])).toBeCloseTo(-0.5)
		expect(weekChange(Array(13).fill(1))).toBeUndefined()
		expect(weekChange([...Array(7).fill(0), ...Array(7).fill(5)])).toBeUndefined()
	})
	test('against before', () => {
		expect(changeOf(110, 100)).toBeCloseTo(0.1)
		expect(changeOf(1, 0)).toBeUndefined()
	})
})
