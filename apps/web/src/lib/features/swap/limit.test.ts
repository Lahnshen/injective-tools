// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'
import { big } from '../trade/math'

// A stand-in for the portfolio module forms.ts loads, which asks the chain.
mock.module('$lib/features/portfolio/actions', () => ({ erc20Of: async () => undefined }))
const { planLimit } = await import('./limit')

// Shaped like INJ/USDT: 18-decimal base, 6-decimal quote, ticks of 0.001, at least 1 USDT an order, a maker rebate.
const market = {
	id: '0xmarket',
	kind: 'spot',
	ticker: 'INJ/USDT',
	baseSymbol: 'INJ',
	quoteSymbol: 'USDT',
	baseDenom: 'inj',
	quoteDenom: 'peggy0xusdt',
	baseDecimals: 18,
	quoteDecimals: 6,
	priceTick: big('0.001'),
	quantityTick: big('0.001'),
	minNotional: big(1),
	makerFeeRate: big('-0.0001'),
	takerFeeRate: big('0.001'),
}
const INJ = 10n ** 18n
const base = { market, bestBid: big('5.24'), bestAsk: big('5.26'), takerFee: big('0.0006') }

describe('planLimit', () => {
	test('a resting sell locks the amount and receives price × amount plus the maker rebate, rounded down', () => {
		const plan = planLimit({ ...base, fromDenom: 'inj', amountIn: INJ, price: big('5.25') })
		expect(plan.isBuy).toBe(false)
		expect(plan.crosses).toBe(false)
		expect(plan.locks).toBe(INJ)
		expect(plan.receive).toBe(5_250_525n) // 5.25 × 1.0001 = 5.250525
		expect(plan.problem).toBeUndefined()
	})

	test('a sell at or under the best bid crosses and pays the taker fee the trader ends up paying', () => {
		const plan = planLimit({ ...base, fromDenom: 'inj', amountIn: INJ, price: big('5.2') })
		expect(plan.crosses).toBe(true)
		expect(plan.receive).toBe(5_196_880n) // 5.2 × (1 − 0.0006)
	})

	test('a buy holds quantity × price × (1 + full taker fee), rounded up, on the quantity tick', () => {
		const plan = planLimit({ ...base, fromDenom: 'peggy0xusdt', amountIn: 10_000_000n, price: big(5) })
		expect(plan.isBuy).toBe(true)
		expect(plan.quantity.toFixed()).toBe('1.998') // 10 / (5 × 1.001) = 1.998001…, down to the tick
		expect(plan.receive).toBe(1_998n * 10n ** 15n)
		expect(plan.locks).toBe(9_999_990n) // 1.998 × 5 × 1.001 = 9.99999
		expect(plan.locks <= 10_000_000n).toBe(true)
	})

	test('refuses what the chain would refuse', () => {
		const sell = (amountIn, price, available) => planLimit({ ...base, fromDenom: 'inj', amountIn, price: big(price), available }).problem?.label
		expect(sell(INJ, '5.2505')).toBe('Check the price')
		expect(sell(INJ + 1n, '5.25')).toBe('Check the amount')
		expect(sell(INJ / 10n, '5')).toBe('Below the minimum')
		expect(sell(INJ, '5.25', INJ - 1n)).toBe('Not enough INJ')
		expect(planLimit({ ...base, fromDenom: 'inj', amountIn: 0n, price: big(5) }).problem?.label).toBe('Enter an amount')
		expect(planLimit({ ...base, fromDenom: 'inj', amountIn: INJ }).problem?.label).toBe('Enter a price')
	})

	test('a buy too small for one quantity tick says so', () => {
		const plan = planLimit({ ...base, fromDenom: 'peggy0xusdt', amountIn: 1_000n, price: big(5) })
		expect(plan.problem?.label).toBe('Amount too small')
	})
})
