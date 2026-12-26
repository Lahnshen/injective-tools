import { describe, expect, test } from 'bun:test'
import { daily } from './economy'
import { DAY } from './series'
import { addHistory, quoteUsd } from './trading'

const TODAY = Date.UTC(2026, 11, 25)

describe('quoteUsd', () => {
	const prices = { inj: 5, 'factory/x/sai': 0.5 }
	test('dollars as they are, INJ at the price given or now, others at their price', () => {
		expect(quoteUsd({ quoteDenom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', quoteSymbol: 'USDT' }, prices)).toBe(1)
		expect(quoteUsd({ quoteDenom: 'erc20:0xa00C', quoteSymbol: 'USDC' }, prices)).toBe(1)
		expect(quoteUsd({ quoteDenom: 'ibc/X', quoteSymbol: 'USDC.e' }, prices)).toBe(1)
		expect(quoteUsd({ quoteDenom: 'inj', quoteSymbol: 'INJ' }, prices)).toBe(5)
		expect(quoteUsd({ quoteDenom: 'inj', quoteSymbol: 'INJ' }, prices, 4.2)).toBe(4.2)
		expect(quoteUsd({ quoteDenom: 'factory/x/sai', quoteSymbol: 'SAI' }, prices)).toBe(0.5)
		expect(quoteUsd({ quoteDenom: 'factory/x/unknown', quoteSymbol: 'UNK' }, prices)).toBeUndefined()
	})
})

describe('addHistory', () => {
	test('adds up per day in USD, without the day still running or days before `from`', () => {
		const byDay = new Map<number, number>()
		const t = [TODAY - 3 * DAY, TODAY - 2 * DAY, TODAY - DAY, TODAY].map((ms) => ms / 1000)
		addHistory(byDay, { marketID: 'a', t, v: [1, 10, 20, 30] }, () => 2, TODAY - 2 * DAY, TODAY)
		addHistory(byDay, { marketID: 'b', t: t.slice(2), v: [5, 7] }, (day) => (day === TODAY - DAY ? 3 : undefined), TODAY - 2 * DAY, TODAY)
		expect([...byDay]).toEqual([
			[TODAY - 2 * DAY, 20],
			[TODAY - DAY, 40 + 15],
		])
	})
})

describe('daily', () => {
	test('DefiLlama points near midnight become one per UTC day, the last year only', () => {
		const s = (ms: number) => ms / 1000
		const points: [number, number][] = [
			[s(TODAY - 400 * DAY), 1],
			[s(TODAY - 2 * DAY) - 2, 2],
			[s(TODAY - DAY) + 29, 3],
		]
		expect(daily(points, TODAY + 5 * 3_600_000)).toEqual([
			[TODAY - 2 * DAY, 2],
			[TODAY - DAY, 3],
		])
	})
})
