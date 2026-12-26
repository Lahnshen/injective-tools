// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { decOf, str } from './decimal'
import { closeOrder, openOrder, usableQuotes, worstPrice } from './quote'

// BTC/USDC PERP as the chain has it (2026-12-24): price tick 1, quantity tick 0.00001, min notional 1 USDC, IMR 0.019231.
const BTC = { id: '0xbtc', priceTick: decOf('1'), quantityTick: decOf('0.00001'), minNotional: decOf('1'), initialMarginRatio: decOf('0.019231') }
// A cheap market with a fine price tick.
const PEPE = { id: '0xpepe', priceTick: decOf('0.0000001'), quantityTick: decOf('1000'), minNotional: decOf('1'), initialMarginRatio: decOf('0.1') }

describe('worstPrice', () => {
	test('a long rounds up to the tick, a short down: never a tighter limit than the slippage', () => {
		expect(str(worstPrice(BTC, 'long', decOf('48189.18'), decOf('48200'), 50))).toBe('48431') // 48430.13 up
		expect(str(worstPrice(BTC, 'short', decOf('48189.18'), decOf('48200'), 50))).toBe('47948') // 47948.23 down
	})
	test('clamped to the indexer’s ±20% band around the mark', () => {
		expect(str(worstPrice(BTC, 'long', decOf('48000'), decOf('40000'), 5000))).toBe('48000')
		expect(str(worstPrice(BTC, 'short', decOf('48000'), decOf('60000'), 5000))).toBe('48000')
	})
	test('a fine tick keeps its decimals', () => {
		expect(str(worstPrice(PEPE, 'long', decOf('0.0000123'), decOf('0.0000123'), 100))).toBe('0.0000125')
	})
})

describe('openOrder', () => {
	test('quantity floored to the tick; margin notional ÷ leverage, floored to 6 decimals', () => {
		const o = openOrder({ market: BTC, direction: 'long', quantity: decOf('0.001009'), leverage: 5, indicative: decOf('48189.18'), mark: decOf('48200'), slippageBps: 50 })
		expect(o).toEqual({ marketId: '0xbtc', direction: 'long', quantity: '0.001', margin: '9.637836', worstPrice: '48431' })
	})
	test('at max leverage the margin rises to what the exchange asks at the worst price', () => {
		const o = openOrder({ market: BTC, direction: 'long', quantity: decOf('0.001'), leverage: 51, indicative: decOf('48189.18'), mark: decOf('48000'), slippageBps: 50 })
		// IMR × notional at the mark + what the long pays above it: 0.019231 × 48 + 0.001 × (48431 − 48000) = 1.354088.
		expect(o.margin).toBe('1.354088')
	})
	test('below the minimum notional, or no price: refused', () => {
		expect(openOrder({ market: BTC, direction: 'long', quantity: decOf('0.00001'), leverage: 5, indicative: decOf('48000'), mark: decOf('48000'), slippageBps: 50 })).toEqual({
			error: 'Minimum is 1 USDC',
		})
		expect(openOrder({ market: BTC, direction: 'long', quantity: decOf('0.1'), leverage: 5, indicative: 0n, mark: decOf('48000'), slippageBps: 50 })).toEqual({ error: 'No price right now' })
	})
	test('a limit is the worst price as is and values the order', () => {
		const o = openOrder({ market: BTC, direction: 'short', quantity: decOf('0.002'), leverage: 2, indicative: decOf('48000'), mark: decOf('48000'), slippageBps: 50, limit: decOf('49000') })
		expect(o).toEqual({ marketId: '0xbtc', direction: 'short', quantity: '0.002', margin: '49', worstPrice: '49000' })
	})
})

describe('closeOrder', () => {
	test('the other side, margin "0", the quantity on its tick', () => {
		expect(closeOrder(BTC, true, decOf('0.000666'), decOf('48000'), decOf('48000'), 50)).toEqual({ marketId: '0xbtc', direction: 'short', quantity: '0.00066', margin: '0', worstPrice: '47760' })
	})
})

describe('usableQuotes', () => {
	const order = { marketId: '0xbtc', direction: 'long', quantity: '0.001', margin: '9.6', worstPrice: '48431' }
	const quote = (maker, price, expiresIn = 2000, extra = {}) => ({ rfqId: 7, marketId: '0xbtc', takerDirection: 'long', taker: 'inj1me', maker, price, signature: '0xab', expiry: { timestamp: 1000 + expiresIn }, ...extra })
	test('drops expiring, too expensive, foreign and duplicate quotes; best first', () => {
		const got = usableQuotes(
			[quote('a', '48300'), quote('b', '48200'), quote('c', '48500'), quote('d', '48100', 300), quote('e', '48000', 2000, { rfqId: 8 }), quote('b', '48250'), quote('f', '48150', 2000, { taker: 'inj1other' })],
			{ rfqId: 7, order, taker: 'inj1me', now: 1000 },
		)
		expect(got.map((q) => q.maker + q.price)).toEqual(['b48200', 'a48300'])
	})
})
