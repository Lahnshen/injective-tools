// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { apy, borrowRate, fits, supplyRate, utilizationAfter } from './rates'

// The loan contract's asset configs and live rates on 2026-12-25 (asset_configs, asset_states).
const INJ = { minRate: 0.01, targetRate: 0.02, maxRate: 0.5, targetUtilization: 0.9, feeRatio: 0.1 }
const USDC = { minRate: 0.02, targetRate: 0.05, maxRate: 1, targetUtilization: 0.8, feeRatio: 0.1 }
const YINJ = { minRate: 0.03, targetRate: 0.08, maxRate: 0.6, targetUtilization: 0.8, feeRatio: 0.1 }
const USDT = { minRate: 0.03, targetRate: 0.08, maxRate: 0.5, targetUtilization: 0.8, feeRatio: 0.1 }
const HINJ = { minRate: 0.075, targetRate: 0.15, maxRate: 1, targetUtilization: 0.8, feeRatio: 0 }

const near = (got: number, want: number, within = 0.005) => expect(Math.abs(got / want - 1)).toBeLessThan(within)

describe('the rate model', () => {
	test('reproduces the live borrow rates', () => {
		near(borrowRate(INJ, 0.68103), 0.01757)
		near(borrowRate(USDC, 0.94666), 0.74623)
		near(borrowRate(YINJ, 0.06341), 0.03396)
		near(borrowRate(HINJ, 0.00877), 0.07582)
		// Lent out past 100 %: the upper line goes on.
		near(borrowRate(USDT, 1.00193), 0.50369)
	})
	test('reproduces the live supply rates', () => {
		near(supplyRate(INJ, 0.68103), 0.01077)
		near(supplyRate(USDC, 0.94666), 0.63624)
		near(supplyRate(HINJ, 0.00877), 0.00067, 0.01)
	})
	test('meets at the target and ends at the max', () => {
		expect(borrowRate(INJ, 0)).toBe(0.01)
		near(borrowRate(INJ, 0.9), 0.02, 1e-9)
		near(borrowRate(INJ, 1), 0.5, 1e-9)
		expect(supplyRate(INJ, 0)).toBe(0)
	})
	test('apy compounds daily, like the API', () => {
		near(apy(0.63624), 0.8883, 0.002)
		expect(apy(0)).toBe(0)
	})
})

const market = (over = {}) => ({ totalSupplied: '1000000', totalBorrowed: '500000', utilization: 0.5, borrowApy: apy(borrowRate(INJ, 0.5)), ...over })

describe('fits', () => {
	test('accepts the model that gives the live rate, refuses one 10 % off', () => {
		expect(fits(INJ, market())).toBe(true)
		expect(fits(INJ, market({ borrowApy: market().borrowApy * 1.1 }))).toBe(false)
		expect(fits(INJ, market({ borrowApy: 0 }))).toBe(false)
	})
})

describe('utilizationAfter', () => {
	test('moves with each action', () => {
		expect(utilizationAfter(market(), 'borrow', 100000n)).toBeCloseTo(0.6)
		expect(utilizationAfter(market(), 'repay', 100000n)).toBeCloseTo(0.4)
		expect(utilizationAfter(market(), 'supply', 250000n)).toBeCloseTo(0.4)
		expect(utilizationAfter(market(), 'withdraw', 375000n)).toBeCloseTo(0.8)
	})
	test('starts from the contract’s utilisation, past 100 % too', () => {
		expect(utilizationAfter(market({ utilization: 1.002, totalBorrowed: '1000000' }), 'repay', 0n)).toBeCloseTo(1.002)
	})
	test('never below 0, and a pool emptied with loans in it is full', () => {
		expect(utilizationAfter(market(), 'repay', 10_000_000n)).toBe(0)
		expect(utilizationAfter(market(), 'withdraw', 1_000_000n)).toBe(1)
	})
})
