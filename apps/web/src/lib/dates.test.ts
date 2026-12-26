// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { fmtAge, fmtDay, fmtDayTime, fmtExactTime, fmtLeft } from './dates'

const now = new Date(2026, 11, 24, 19, 38).getTime()
const MINUTE = 60_000
const DAY = 86_400_000

describe('dates', () => {
	test('the year only when it is another one', () => {
		expect(fmtDay(now, now)).toBe('Dec 24')
		expect(fmtDay(new Date(2025, 5, 1, 12), now)).toBe('Jun 1, 2025')
		expect(fmtDayTime(now - MINUTE, now)).toBe('Dec 24, 19:37')
		expect(fmtDayTime(new Date(2027, 0, 9, 3, 5), now)).toBe('Jan 9, 2027, 03:05')
		expect(fmtDayTime(new Date(2026, 11, 24, 0, 5), now)).toBe('Dec 24, 00:05')
	})
	test('in full, with the time zone', () => expect(fmtExactTime(now)).toMatch(/^Dec 24, 2026, 19:38:00 \S+$/))
	test('how long ago', () => {
		expect(fmtAge(now - 5_000, now)).toBe('5s')
		expect(fmtAge(now - 90_000, now)).toBe('1m')
		expect(fmtAge(now + 3_000, now)).toBe('0s') // a clock a little ahead
		expect(fmtAge(new Date(now - 3 * DAY).toISOString(), now)).toBe('3d')
		expect(fmtAge(now - 65 * DAY, now)).toBe('2mo')
		expect(fmtAge(now - 800 * DAY, now)).toBe('2y')
	})
	test('how long still', () => {
		expect(fmtLeft(20_000)).toBe('under 1m')
		expect(fmtLeft(12 * MINUTE + 5_000)).toBe('12m')
		expect(fmtLeft(4 * 60 * MINUTE + 12 * MINUTE)).toBe('4h 12m')
		expect(fmtLeft(2 * DAY + 4 * 60 * MINUTE)).toBe('2d 4h')
		expect(fmtLeft(3 * DAY)).toBe('3d')
	})
})
