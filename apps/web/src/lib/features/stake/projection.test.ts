// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { addMonths, perPeriod, progress, project, stakeRates, yearlyEarnings } from './projection'

describe('earnings', () => {
	test('each stake at its own APR', () => {
		// 1,000 INJ at 7.5% and 240.5 INJ at 6.8%: 75 + 16.354 = 91.354 INJ a year.
		expect(yearlyEarnings([{ amount: 1000, apr: 0.075 }, { amount: 240.5, apr: 0.068 }])).toBeCloseTo(91.354, 6)
		expect(yearlyEarnings([])).toBe(0)
	})
	test('idle stake lowers what it all pays, not what more stake would get', () => {
		// 100 INJ with a jailed validator, 1 INJ at 7.36%: 0.0736 INJ a year on 101.
		const r = stakeRates([{ amount: 100, apr: 0 }, { amount: 1, apr: 0.0736 }])
		expect(r.all).toBeCloseTo(0.0736 / 101, 12)
		expect(r.pay).toBeCloseTo(0.0736, 12)
		const healthy = stakeRates([{ amount: 3, apr: 0.07 }, { amount: 1, apr: 0.06 }])
		expect(healthy.all).toBeCloseTo(0.0675, 12)
		expect(healthy.pay).toBe(healthy.all)
		expect(stakeRates([{ amount: 100, apr: 0 }])).toEqual({ all: 0, pay: undefined })
		expect(stakeRates([])).toEqual({ all: undefined, pay: undefined })
	})
	test('a year splits into months, weeks and days', () => {
		const p = perPeriod(98.7)
		expect(p.year).toBe(98.7)
		expect(p.month).toBeCloseTo(8.225, 9)
		expect(p.week).toBeCloseTo((98.7 * 7) / 365, 9)
		expect(p.day).toBeCloseTo(0.270411, 6)
	})
})

describe('projection', () => {
	const start = new Date(2026, 11, 25, 12).getTime()

	test('simple: the rewards are left aside, so they grow in a straight line', () => {
		const p = project(1000, 0.08, 3, false, start)
		expect(p.times.length).toBe(37)
		expect(p.earned[0]).toBe(0)
		expect(p.earned[12]).toBeCloseTo(80, 9)
		expect(p.total).toBeCloseTo(240, 9)
		expect(p.principal.every((v) => v === 1000)).toBe(true)
	})

	test('monthly: restaked every month at a twelfth of the APR', () => {
		const p = project(1000, 0.08, 1, true, start)
		expect(p.earned[1]).toBeCloseTo(1000 * (0.08 / 12), 9)
		expect(p.total).toBeCloseTo(1000 * ((1 + 0.08 / 12) ** 12 - 1), 9) // 83.00 INJ
		expect(project(1000, 0.08, 5, true, start).total).toBeGreaterThan(project(1000, 0.08, 5, false, start).total)
	})

	test('nothing to project from nothing', () => {
		expect(project(0, 0.08, 1, true, start).total).toBe(0)
		expect(project(Number.NaN, 0.08, 1, false, start).total).toBe(0)
		expect(project(100, Number.NaN, 1, false, start).total).toBe(0)
	})

	test('points fall on the same day of each month', () => {
		expect(new Date(addMonths(start, 1)).getMonth()).toBe(0)
		expect(new Date(addMonths(start, 1)).getDate()).toBe(25)
		// The 31st of January plus one month is the last of February.
		expect(new Date(addMonths(new Date(2027, 0, 31).getTime(), 1)).getDate()).toBe(28)
	})
})

describe('progress of a wait', () => {
	const day = 86_400_000
	test('from 0 at the start to 1 at the end', () => {
		const now = 1_000_000_000_000
		expect(progress(now + 21 * day, 21, now)).toBe(0)
		expect(progress(now + 7 * day, 21, now)).toBeCloseTo(2 / 3, 9)
		expect(progress(now - day, 21, now)).toBe(1)
	})
})
