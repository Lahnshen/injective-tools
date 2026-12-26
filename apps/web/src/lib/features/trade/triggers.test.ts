// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { big } from './math'
import { checkTrigger, priceForReturn, triggerMsg, triggerMsgs, triggerWorstPrice } from './triggers'

// BTC/USDC PERP as the chain has it: USDC with 6 decimals, price tick 1, quantity tick 0.0001.
const market = {
	id: '0x0ee7ca44147bab6ec81ac293b5fe7915488e612af59964b2d663d6008d861dee',
	kind: 'perp',
	ticker: 'BTC/USDC PERP',
	baseSymbol: 'BTC',
	quoteSymbol: 'USDC',
	quoteDenom: 'erc20:0xa00a6a3c2bc7da0a31b1fc1b8b5e6b6b5d7b3b4f',
	baseDecimals: 0,
	quoteDecimals: 6,
	priceTick: big('1'),
	quantityTick: big('0.0001'),
	minNotional: big('1'),
	makerFeeRate: big('0.0001'),
	takerFeeRate: big('0.0005'),
	initialMarginRatio: big('0.02'),
	maintenanceMarginRatio: big('0.01'),
	maxLeverage: 50,
	fundingInterval: 3600,
}
const ADDRESS = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const SUBACCOUNT = '0xff867e1f46c023dfc10267af765744ef7999f8f2000000000000000000000000'
// 0.01 BTC long at 50,000 with 100 USDC of margin (5x): liquidated near 40,404.
const long = { market, subaccountId: SUBACCOUNT, isLong: true, quantity: big('0.01'), entry: big('50000'), mark: big('50200'), margin: big('100'), liquidation: big('40404.04') }
const short = { ...long, isLong: false, mark: big('49800'), liquidation: big('59405.94') }

const order = (msg) => msg.toData().order

describe('triggerWorstPrice', () => {
	test('1 % past the trigger at least, on the tick, toward the losing side', () => {
		expect(triggerWorstPrice(long, big('52000'), 50).toFixed()).toBe('51480') // 52,000 × 0.99
		expect(triggerWorstPrice(short, big('48000'), 50).toFixed()).toBe('48480') // 48,000 × 1.01
		expect(triggerWorstPrice(long, big('52001'), 200).toFixed()).toBe('50960') // 50,960.98 down
		expect(triggerWorstPrice(short, big('48001'), 200).toFixed()).toBe('48962') // 48,961.02 up
	})
})

describe('checkTrigger', () => {
	test('take profit above the mark for a long, below for a short', () => {
		expect(checkTrigger(long, 'tp', big('52000'))).toMatchObject({ ofMargin: 0.2 })
		expect(checkTrigger(long, 'tp', big('50100')).error).toBe('Must be above the mark price')
		expect(checkTrigger(short, 'tp', big('48000')).pnl.toFixed()).toBe('20')
		expect(checkTrigger(short, 'tp', big('49900')).error).toBe('Must be below the mark price')
	})
	test('stop loss the other way, and before the liquidation price', () => {
		const sl = checkTrigger(long, 'sl', big('49000'))
		expect(sl.pnl.toFixed()).toBe('-10')
		expect(sl.ofMargin).toBe(-0.1)
		expect(checkTrigger(long, 'sl', big('50300')).error).toBe('Must be below the mark price')
		expect(checkTrigger(long, 'sl', big('40000')).error).toBe('Past the liquidation price')
		expect(checkTrigger(short, 'sl', big('60000')).error).toBe('Past the liquidation price')
		expect(checkTrigger(short, 'sl', big('51000')).pnl.toFixed()).toBe('-10')
		// No liquidation price (more margin than notional): any stop below the mark.
		expect(checkTrigger({ ...long, liquidation: big('-1') }, 'sl', big('100')).pnl.toFixed()).toBe('-499')
	})
	test('nothing typed', () => {
		expect(checkTrigger(long, 'tp', big('0')).error).toBe('Enter a price')
	})
})

describe('priceForReturn', () => {
	test('the price for a share of the margin, rounded to the tick', () => {
		expect(priceForReturn(long, 0.25).toFixed()).toBe('52500') // +25 USDC on 0.01 BTC: +2,500
		expect(priceForReturn(long, -0.1).toFixed()).toBe('49000')
		expect(priceForReturn(short, 0.5).toFixed()).toBe('45000')
		expect(priceForReturn({ ...short, margin: big('33.333') }, -0.1).toFixed()).toBe('50333') // 50,333.33 down
	})
})

describe('triggerMsg', () => {
	test('a long’s take profit: take_sell, margin 0, worst price below the trigger, from its own subaccount', () => {
		const o = order(triggerMsg(long, 'tp', big('52000'), 50, ADDRESS))
		expect(o.orderType).toBe(6) // TAKE_SELL
		expect(o.orderInfo.subaccountId).toBe(SUBACCOUNT)
		expect(o.orderInfo.feeRecipient).toBe(ADDRESS)
		// Dec strings (× 10^18) of chain units (× 10^6 for USDC prices).
		expect(o.orderInfo.price).toBe('51480000000000000000000000000')
		expect(o.orderInfo.quantity).toBe('10000000000000000')
		expect(o.triggerPrice).toBe('52000000000000000000000000000')
		expect(o.margin).toBe('0')
	})
	test('types for each side', () => {
		expect(order(triggerMsg(long, 'sl', big('49000'), 50, ADDRESS)).orderType).toBe(4) // STOP_SELL
		expect(order(triggerMsg(short, 'tp', big('48000'), 50, ADDRESS)).orderType).toBe(5) // TAKE_BUY
		expect(order(triggerMsg(short, 'sl', big('51000'), 50, ADDRESS)).orderType).toBe(3) // STOP_BUY
	})
	test('a price off the tick goes onto it', () => {
		expect(order(triggerMsg(long, 'tp', big('52000.7'), 50, ADDRESS)).triggerPrice).toBe('52000000000000000000000000000')
	})
})

describe('triggerMsgs', () => {
	test('cancels first, then take profit and stop loss; one of each printed to check by eye', () => {
		const msgs = triggerMsgs(long, { tp: big('52000'), sl: big('49000') }, [{ hash: '0xabc', marketId: market.id, subaccountId: SUBACCOUNT }], 50, ADDRESS)
		const data = msgs.map((m) => m.toData())
		expect(data.map((d) => d['@type'])).toEqual([
			'/injective.exchange.v1beta1.MsgCancelDerivativeOrder',
			'/injective.exchange.v1beta1.MsgCreateDerivativeMarketOrder',
			'/injective.exchange.v1beta1.MsgCreateDerivativeMarketOrder',
		])
		for (const d of data) console.log(JSON.stringify(d, null, 1))
		expect(triggerMsgs(long, { sl: big('49000') }, [], 50, ADDRESS)).toHaveLength(1)
	})
})
