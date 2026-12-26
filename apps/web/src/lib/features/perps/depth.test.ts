// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { big } from '$lib/features/trade/math'
import { bidShare, defaultStep, depthNear, groupLevels, nearPrice, spreadOf } from './depth'

const level = (price: string, quantity: string) => ({ price: big(price), quantity: big(quantity), p: Number(price), q: Number(quantity) })

describe('defaultStep', () => {
	test('the widest grouping within a basis point of the price', () => {
		expect(defaultStep(big('1'), 50_000)).toBe(5)
		expect(defaultStep(big('0.0001'), 5.26)).toBe(5)
		expect(defaultStep(big('0.01'), 392)).toBe(2)
		expect(defaultStep(big('0.1'), 7.5)).toBe(1)
		expect(defaultStep(big('1'), undefined)).toBe(1)
	})
})

describe('groupLevels', () => {
	const bids = [level('100.7', '1'), level('100.3', '2'), level('99.9', '3'), level('99.0', '4')]
	const asks = [level('101.1', '1'), level('101.9', '2'), level('102.1', '3')]
	test('bids round down, asks up, sizes add up, totals run from the best price', () => {
		expect(groupLevels(bids, big('1'), 'bid').map((r) => [r.price.toFixed(), r.size, r.total])).toEqual([
			['100', 3, 3],
			['99', 7, 10],
		])
		expect(groupLevels(asks, big('1'), 'ask').map((r) => [r.price.toFixed(), r.size, r.total])).toEqual([
			['102', 3, 3],
			['103', 3, 6],
		])
	})
	test('at most max rows', () => {
		expect(groupLevels(bids, big('0.1'), 'bid', 2)).toHaveLength(2)
	})
	test('a price on a group’s edge stays in it despite float error', () => {
		expect(groupLevels([level('0.3', '1')], big('0.1'), 'bid')[0].price.toFixed()).toBe('0.3')
		expect(groupLevels([level('0.3', '1')], big('0.1'), 'ask')[0].price.toFixed()).toBe('0.3')
	})
})

describe('nearPrice', () => {
	const bids = [level('49644', '0.6'), level('40100', '0.01'), level('1', '510')]
	test('leaves out what is nowhere near the price', () => {
		expect(nearPrice(bids, 49_660).map((l) => l.p)).toEqual([49_644, 40_100])
		expect(nearPrice([level('49694', '1'), level('88556', '0.01')], 49_660).map((l) => l.p)).toEqual([49_694])
	})
	test('all of them when none is near or the price isn’t known', () => {
		expect(nearPrice([level('1', '510')], 49_660)).toHaveLength(1)
		expect(nearPrice(bids, undefined)).toHaveLength(3)
	})
})

describe('spreadOf and bidShare', () => {
	test('spread in price and percent of the middle', () => {
		const s = spreadOf(big('99'), big('101'))
		expect(s.abs.toFixed()).toBe('2')
		expect(s.pct).toBe(0.02)
		expect(spreadOf(undefined, big('1'))).toBeUndefined()
	})
	test('the buyers’ share of what’s shown', () => {
		expect(bidShare([{ total: 3 }], [{ total: 1 }])).toBe(0.75)
		expect(bidShare([], [])).toBeUndefined()
	})
})

describe('depthNear', () => {
	test('the size within 1% of the mark', () => {
		const bids = [level('99.5', '1'), level('99', '2'), level('98.9', '5')]
		expect(depthNear(bids, big('100'), 0.01, 'bid').toFixed()).toBe('3')
		expect(depthNear([level('101.5', '1')], big('100'), 0.01, 'ask').toFixed()).toBe('0')
	})
})
