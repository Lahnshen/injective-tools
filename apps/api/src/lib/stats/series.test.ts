import { describe, expect, test } from 'bun:test'
import { DAY, HOUR, dayKey, dayStart, dayTargets, daysFrom, hourTargets, hoursFrom, nAt, usualFrom, type Mark } from './series'

const NOW = Date.UTC(2026, 11, 25, 13, 30) // 25 Dec 2026, 13:30 UTC
const TODAY = Date.UTC(2026, 11, 25)

describe('targets', () => {
	test('midnights: today back, one more than the days', () => {
		const t = dayTargets(NOW, 3)
		expect(t).toEqual([TODAY, TODAY - DAY, TODAY - 2 * DAY, TODAY - 3 * DAY])
		expect(dayKey(t[3]!)).toBe('2026-12-22')
	})

	test('hour starts: this hour back', () => {
		expect(hourTargets(NOW, 2)).toEqual([Date.UTC(2026, 11, 25, 13), Date.UTC(2026, 11, 25, 12), Date.UTC(2026, 11, 25, 11)])
	})
})

describe('daysFrom', () => {
	// A chain doing 100 transactions and 10 blocks an hour.
	const markAt = (ms: number): Mark => ({ n: 1_000 + (ms - TODAY + 30 * DAY) / HOUR * 100, h: 50 + (ms - TODAY + 30 * DAY) / HOUR * 10 })
	const midnights = new Map(dayTargets(NOW, 5).map((ms) => [ms, markAt(ms)]))

	test('whole days ending yesterday, oldest first', () => {
		const days = daysFrom(midnights, NOW, 5)
		expect(days.map((d) => d.day)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'])
		expect(days.every((d) => d.txs === 2400 && d.blocks === 240)).toBe(true)
	})

	test('a missing midnight cuts the run: no gaps', () => {
		const holed = new Map(midnights)
		holed.delete(TODAY - 3 * DAY)
		expect(daysFrom(holed, NOW, 5).map((d) => d.day)).toEqual(['2026-12-23', '2026-12-24'])
	})

	test('before today’s midnight is read, the run ends a day earlier', () => {
		const noToday = new Map(midnights)
		noToday.delete(TODAY)
		expect(daysFrom(noToday, NOW, 5).map((d) => d.day)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'])
		noToday.delete(TODAY - DAY)
		expect(daysFrom(noToday, NOW, 5)).toEqual([])
	})

	test('an exact count from two midnights', () => {
		const m = new Map<number, Mark>([
			[TODAY - DAY, { n: 3_246_000_000, h: 197_400_000 }],
			[TODAY, { n: 3_248_043_957, h: 197_543_132 }],
		])
		expect(daysFrom(m, NOW, 730)).toEqual([{ day: '2026-12-24', txs: 2_043_957, blocks: 143_132 }])
	})
})

describe('hoursFrom', () => {
	test('the last whole hours, oldest first, with their start', () => {
		const marks = new Map(hourTargets(NOW, 3).map((ms, i) => [ms, { n: 1000 - i * 50 - i * i, h: 100 - i * 6 }]))
		expect(hoursFrom(marks, NOW, 3)).toEqual([
			{ time: Date.UTC(2026, 11, 25, 10), txs: 55, blocks: 6 },
			{ time: Date.UTC(2026, 11, 25, 11), txs: 53, blocks: 6 },
			{ time: Date.UTC(2026, 11, 25, 12), txs: 51, blocks: 6 },
		])
	})
})

describe('usual', () => {
	/** Hourly marks for the last 8 days of a chain doing `perHour(hour of day)` transactions each hour. */
	function chain(perHour: (hourOfDay: number) => number) {
		const marks = new Map<number, Mark>()
		let n = 0
		const hours = hourTargets(NOW, 8 * 24).reverse()
		for (const ms of hours) {
			marks.set(ms, { n, h: 0 })
			n += perHour(new Date(ms).getUTCHours())
		}
		return marks
	}

	test('reads within the hour on a straight line', () => {
		const marks = chain(() => 120)
		const h = Date.UTC(2026, 11, 24, 5)
		expect(nAt(marks, h + 15 * 60_000)! - nAt(marks, h)!).toBe(30)
		expect(nAt(marks, NOW + HOUR)).toBeUndefined()
	})

	test('the average of the last 7 days up to this time of day', () => {
		// 100 an hour before noon, 200 after: by 13:30, 12 × 100 + 200 + 100 = 1,500.
		expect(usualFrom(chain((h) => (h < 12 ? 100 : 200)), NOW)).toBe(1500)
	})

	test('left out until the hours of all 7 days are there', () => {
		const marks = chain(() => 100)
		marks.delete(dayStart(NOW - 7 * DAY))
		expect(usualFrom(marks, NOW)).toBeUndefined()
	})
})
