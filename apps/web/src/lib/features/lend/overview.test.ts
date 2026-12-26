// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { bestSupply, healthGauge, healthTone, interest, marketTotals } from './overview'

const market = (over = {}) => ({
	denom: 'inj',
	symbol: 'INJ',
	decimals: 6,
	priceUsd: 2,
	totalSupplied: '1000000000', // 1,000
	totalBorrowed: '400000000', // 400
	loanCutoffRatio: 0.9,
	borrowAllowed: true,
	depositAllowed: true,
	supplyApy: 0.01,
	borrowApy: 0.02,
	...over,
})

describe('marketTotals', () => {
	test('values supply and loans, and what can be borrowed within the cutoff', () => {
		const t = marketTotals([market(), market({ denom: 'x', totalBorrowed: '950000000', borrowAllowed: true }), market({ denom: 'y', borrowAllowed: false })])
		expect(t.supplied).toBeCloseTo(6000)
		expect(t.borrowed).toBeCloseTo(800 + 1900 + 800)
		// inj: 900 cutoff − 400 = 500 → $1,000; x: past its cutoff → 0; y: borrowing off.
		expect(t.borrowable).toBeCloseTo(1000)
	})
})

describe('bestSupply', () => {
	test('the highest known yield among markets that take deposits', () => {
		const ms = [market({ denom: 'a' }), market({ denom: 'b' }), market({ denom: 'c', depositAllowed: false })]
		const yields = { a: 0.05, b: undefined, c: 0.9 }
		expect(bestSupply(ms, (m) => yields[m.denom])?.market.denom).toBe('a')
		expect(bestSupply([], () => 1)).toBeUndefined()
	})
})

const account = (over = {}) => ({
	deposits: [{ denom: 'inj', usd: 1000 }],
	debts: [{ denom: 'usdt', usd: 200 }],
	collateralUsd: 1000,
	debtUsd: 200,
	borrowLimitUsd: 750,
	liquidationThresholdUsd: 850,
	health: 4.25,
	...over,
})

describe('healthGauge', () => {
	test('a bar that ends at liquidation, with the limit on it and the room under the limit', () => {
		const g = healthGauge(account())
		expect(g.used).toBeCloseTo(200 / 850)
		expect(g.limit).toBeCloseTo(750 / 850)
		expect(g.room).toBeCloseTo(750 * 0.95 - 200)
	})
	test('past the limit: no room, and a full bar past liquidation', () => {
		expect(healthGauge(account({ debtUsd: 900 })).room).toBe(0)
		expect(healthGauge(account({ debtUsd: 900 })).used).toBe(1)
		expect(healthGauge(account({ liquidationThresholdUsd: 0, borrowLimitUsd: 0, debtUsd: 5 })).used).toBe(1)
	})
})

describe('healthTone', () => {
	test('short under 1.2, warning under 1.5', () => {
		expect(healthTone(1.1)).toBe('short')
		expect(healthTone(1.3)).toBe('warning')
		expect(healthTone(3)).toBe('long')
		expect(healthTone(undefined)).toBe('default')
	})
})

describe('interest', () => {
	const markets = { inj: market({ supplyApy: 0.1 }), usdt: market({ denom: 'usdt', borrowApy: 0.5 }) }
	test('earned minus paid, a year and a day, and on the net worth', () => {
		const r = interest(account(), (d) => markets[d], (m) => m.supplyApy)
		expect(r.year).toBeCloseTo(100 - 100)
		expect(interest(account({ debts: [] , debtUsd: 0 }), (d) => markets[d], (m) => m.supplyApy).onNet).toBeCloseTo(0.1)
		expect(r.day).toBeCloseTo(r.year / 365)
	})
	test('unknown while a deposit’s yield is', () => {
		expect(interest(account(), (d) => markets[d], () => undefined)).toBeUndefined()
	})
	test('no share of a net worth that isn’t positive', () => {
		expect(interest(account({ debtUsd: 1000 }), (d) => markets[d], (m) => m.supplyApy).onNet).toBeUndefined()
	})
})
