// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { big, liquidationAfter, liquidationPrice, orderMargin, parseDecimal, toTick, unrealizedPnl } from './math'

describe('toTick', () => {
	test('down by default, up when asked; exact values stay', () => {
		expect(toTick(big('0.001009'), big('0.00001')).toFixed()).toBe('0.001')
		expect(toTick(big('48430.13'), big('1'), 'up').toFixed()).toBe('48431')
		expect(toTick(big('0.0000125'), big('0.0000001'), 'up').toFixed()).toBe('0.0000125')
		expect(toTick(big('12345'), big('1000')).toFixed()).toBe('12000')
	})
})

describe('parseDecimal', () => {
	test('plain decimals only', () => {
		expect(parseDecimal('1,000.5')?.toFixed()).toBe('1000.5')
		expect(parseDecimal('.5')?.toFixed()).toBe('0.5')
		expect(parseDecimal('1e5')).toBeUndefined()
		expect(parseDecimal('.')).toBeUndefined()
	})
})

describe('orderMargin', () => {
	test('notional ÷ leverage when the mark check is lower', () => {
		const m = orderMargin({ isBuy: true, price: big('48000'), quantity: big('0.001'), leverage: 5, initialMarginRatio: big('0.019231'), markPrice: big('48000') })
		expect(m.toFixed()).toBe('9.6')
	})
	test('a buy far above the mark needs what the exchange asks against the mark (moved 1% against it)', () => {
		// 0.001 × (49000 − 48000 × 0.99 × (1 − 0.019231)) = 2.393857
		const m = orderMargin({ isBuy: true, price: big('49000'), quantity: big('0.001'), leverage: 51, initialMarginRatio: big('0.019231'), markPrice: big('48000') })
		expect(m.toFixed(6)).toBe('2.393857')
	})
})

describe('liquidationPrice', () => {
	test('matches the indexer for a real BTC long (0.00066 at 59,637, margin 15.914958 after funding, MMR 1%)', () => {
		const p = liquidationPrice({ isLong: true, entry: big('59637'), quantity: big('0.00066'), margin: big('15.914958243297'), maintenanceMarginRatio: big('0.01') })
		// The indexer said 35,882.2493980762.
		expect(p.toFixed(4)).toBe('35882.2494')
	})
	test('a long with more margin than notional can’t be liquidated: 0', () => {
		expect(liquidationPrice({ isLong: true, entry: big('100'), quantity: big('1'), margin: big('150'), maintenanceMarginRatio: big('0.01') }).toFixed()).toBe('0')
	})
	test('a short: (entry × q + margin) ÷ (q × (1 + MMR))', () => {
		expect(liquidationPrice({ isLong: false, entry: big('100'), quantity: big('2'), margin: big('20'), maintenanceMarginRatio: big('0.01') }).toFixed(4)).toBe('108.9109')
	})
})

describe('unrealizedPnl', () => {
	test('long gains when the mark rises, short loses', () => {
		expect(unrealizedPnl(true, big('59637'), big('48205.54'), big('0.00066')).toFixed(4)).toBe('-7.5448')
		expect(unrealizedPnl(false, big('100'), big('90'), big('2')).toFixed()).toBe('20')
	})
})

describe('liquidationAfter', () => {
	const mmr = big('0.05')
	const order = (isLong, quantity, price = '100', margin = '20') => ({ isLong, price: big(price), quantity: big(quantity), margin: big(margin) })
	const position = (isLong, quantity, entry = '100', margin = '20') => ({ isLong, entry: big(entry), quantity: big(quantity), margin: big(margin) })
	const of = (o) => liquidationPrice({ ...o, entry: o.price ?? o.entry, maintenanceMarginRatio: mmr }).toFixed(6)

	test('without a position, the order’s own', () => {
		expect(liquidationAfter(order(true, '1'), undefined, mmr).toFixed(6)).toBe(of(order(true, '1')))
	})
	test('merged with a position on its side', () => {
		// 1 at 100 with 20, and 3 at 80 with 60: 4 at 85 with 80 → (340 − 80) / (4 × 0.95)
		expect(liquidationAfter(order(true, '1'), position(true, '3', '80', '60'), mmr).toFixed(6)).toBe('68.421053')
	})
	test('nothing when the order only shrinks the position on the other side', () => {
		expect(liquidationAfter(order(false, '1'), position(true, '3'), mmr)).toBeUndefined()
		expect(liquidationAfter(order(false, '3'), position(true, '3'), mmr)).toBeUndefined()
	})
	test('what’s left of an order that flips the position, with its share of the margin', () => {
		expect(liquidationAfter(order(false, '4', '100', '40'), position(true, '3'), mmr).toFixed(6)).toBe(of(order(false, '1', '100', '10')))
	})
})
