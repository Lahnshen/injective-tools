// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

const SPOT = { id: '0xspot', kind: 'spot', ticker: 'INJ/USDC', status: 'active', baseDenom: 'inj', quoteDenom: 'usdc', baseDecimals: 18, quoteDecimals: 6, oracleScaleFactor: 0 }
const PERP = { id: '0xperp', kind: 'perp', ticker: 'ETH/USDC PERP', status: 'active', quoteDenom: 'usdc', baseDecimals: 0, quoteDecimals: 6, oracleScaleFactor: 0 }
const SYMBOLS = { inj: 'INJ', usdc: 'USDC' }
mock.module('./lookups', () => ({
	marketInfo: async (id) => ({ '0xspot': SPOT, '0xperp': PERP })[id],
	baseSymbol: (ticker) => ticker.split('/')[0],
	subaccountOwner: (id) => ({ owner: id.slice(0, 42), index: BigInt(`0x${id.slice(42)}`) }),
	tokenInfo: async () => undefined,
}))
const { specs } = await import('./exchange-orders')

const ME = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const SUB = '0xff867e1f46c023dfc10267af765744ef7999f8f2' + '0'.repeat(24)
const BATCH = 'injective.exchange.v2.MsgBatchUpdateOrders'
const hash = (n) => `0x${String(n).repeat(64)}`

const order = (market_id, order_type, price, quantity, { cid = '', margin, sub = SUB, trigger_price = null } = {}) => ({
	market_id,
	order_type,
	trigger_price,
	order_info: { subaccount_id: sub, fee_recipient: ME, price, quantity, cid },
	...(margin === undefined ? {} : { margin }),
})
const event = (type, attrs) => ({ type: `injective.exchange.v2.${type}`, attributes: Object.entries(attrs).map(([key, v]) => ({ key, value: JSON.stringify(v) })) })
const resting = (o, order_hash) => ({ ...o, order_hash, fillable: o.order_info.quantity })

/** A sentence or a cell as people read it. */
const read = (parts) =>
	parts
		.map((p) => {
			if (p.kind === 'amount') return `${p.amount} ${SYMBOLS[p.denom]}`
			if (p.kind === 'market') return { '0xspot': SPOT, '0xperp': PERP }[p.id].ticker
			return p.unit ? `${p.text} ${p.unit}` : p.text
		})
		.join('')
const say = async (type, v, events = [], code = 0) => specs[type].describe({ sender: ME, ...v }, { tx: { code }, events, msgIndex: 0 })
/** The table's sections, each row's cells by their column. */
function table(d) {
	const [{ table: t }] = d.groups
	return Object.fromEntries(t.sections.map((s) => [s.label, s.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c.label, read(r[i])]).filter(([, x]) => x)))]).filter(([, rows]) => rows.length))
}

describe('a batch of orders', () => {
	const long = order('0xperp', 'BUY_PO', '1565.6', '2', { cid: 'a', margin: '391.4' })
	const short = order('0xperp', 'SELL', '1600', '1', { cid: 'b', margin: '200' })
	const sell = order('0xspot', 'SELL', '28', '0.037', { cid: 'c' })

	test('what was placed, refused and cancelled stands apart, with the reason', async () => {
		const d = await say(
			BATCH,
			{ spot_orders_to_create: [sell], derivative_orders_to_create: [long, short], spot_orders_to_cancel: [{ market_id: '0xspot', subaccount_id: SUB, order_hash: '', cid: 'x' }], derivative_orders_to_cancel: [{ market_id: '0xperp', subaccount_id: SUB, order_hash: hash(7), cid: '' }] },
			[
				event('EventNewDerivativeOrders', { market_id: '0xperp', buy_orders: [resting(long, hash(1))], sell_orders: [] }),
				event('EventOrderFail', { account: 'x', hashes: [hash(2)], flags: [26], cids: ['b'] }),
				event('EventCancelDerivativeOrder', { market_id: '0xperp', limit_order: { ...resting(order('0xperp', 'BUY', '1500', '3', { margin: '900', cid: 'y' }), hash(7)), fillable: '1' } }),
				event('EventOrderCancelFail', { market_id: '0xspot', subaccount_id: SUB, order_hash: '', cid: 'x', description: 'invalid order identifier string: struct field error' }),
			],
		)
		expect(read(d.summary)).toBe('Place 3 orders and cancel 2 on INJ/USDC and ETH/USDC PERP')
		const t = table(d)
		expect(Object.keys(t)).toEqual(['Placed', 'Not placed', 'Cancelled', 'Not cancelled'])
		expect(t['Placed']).toEqual([
			{ Side: 'Sell', Market: 'INJ/USDC', Size: '0.037 INJ', Price: '28 USDC', 'Client order id': 'c' },
			{ Side: 'Long Post-only', Market: 'ETH/USDC PERP', Size: '2 ETH', Price: '1565.6 USDC', Margin: '391.4 USDC 8x', 'Client order id': 'a' },
		])
		expect(t['Not placed']).toMatchObject([{ Side: 'Short', Result: 'Insufficient margin' }])
		// Two of its three had filled.
		expect(t['Cancelled']).toMatchObject([{ Side: 'Long', Size: '1 of 3 ETH', Price: '1500 USDC' }])
		expect(t['Not cancelled']).toEqual([{ Side: 'Not on the book', Market: 'INJ/USDC', 'Client order id': 'x' }])
	})

	test('ids are hashes when all are known', async () => {
		const d = await say(BATCH, { derivative_orders_to_create: [long, short] }, [event('EventNewDerivativeOrders', { market_id: '0xperp', buy_orders: [resting(long, hash(1))], sell_orders: [resting(short, hash(2))] })])
		expect(table(d)['Placed'].map((r) => r['Order'])).toEqual([hash(1), hash(2)])
		expect(table(d)['Placed'][0]['Market']).toBeUndefined() // the sentence says it for all of them
	})

	test('a batch of one is that order', async () => {
		const only = { spot_orders_to_create: [sell] }
		expect(specs[BATCH].label(only)).toBe('Limit sell')
		const d = await say(BATCH, only)
		expect([d.title, read(d.summary), d.groups]).toEqual(['Limit sell', 'Sell 0.037 INJ at 28 USDC on INJ/USDC', undefined])

		const cancel = { derivative_orders_to_cancel: [{ market_id: '0xperp', subaccount_id: SUB, order_hash: hash(7), cid: '' }] }
		expect(specs[BATCH].label(cancel)).toBe('Cancel order')
		const off = await say(BATCH, cancel, [event('EventCancelDerivativeOrder', { market_id: '0xperp', limit_order: resting(order('0xperp', 'SELL', '1500', '3', { margin: '0' }), hash(7)) })])
		expect(read(off.summary)).toBe('Cancel order: close long 3 ETH at 1500 USDC on ETH/USDC PERP')
	})

	test('a cancel-all lists what it took off, or says there was nothing', async () => {
		const all = { subaccount_id: SUB, spot_market_ids_to_cancel_all: ['0xspot'] }
		const d = await say(BATCH, all, [event('EventCancelSpotOrder', { market_id: '0xspot', order: resting(sell, hash(3)) })])
		expect(read(d.summary)).toBe('Cancel all orders on INJ/USDC')
		expect(table(d)).toEqual({ Cancelled: [{ Side: 'Sell', Size: '0.037 INJ', Price: '28 USDC', Order: hash(3) }] })
		const none = await say(BATCH, all, [event('Other', {})])
		expect(none.groups).toEqual([])
		expect(none.rows.map((r) => [r.label, read(r.value)])).toContainEqual(['Cancelled', 'None were open'])
	})

	test('a failed transaction says what it would have done', async () => {
		const d = await say(BATCH, { derivative_orders_to_create: [long, short], derivative_orders_to_cancel: [{ market_id: '0xperp', subaccount_id: SUB, order_hash: hash(7), cid: '' }] }, [], 5)
		expect(Object.keys(table(d))).toEqual(['To place', 'To cancel'])
	})

	test('refused orders that can’t be told apart are counted', async () => {
		const plain = [order('0xspot', 'BUY', '5', '1'), order('0xspot', 'BUY', '4', '1')]
		const d = await say(BATCH, { spot_orders_to_create: plain }, [event('EventOrderFail', { account: 'x', hashes: [hash(2)], flags: [6], cids: [''] })])
		expect(Object.keys(table(d))).toEqual(['Orders'])
		expect(d.rows.map((r) => [r.label, read(r.value)])).toContainEqual(['Failed', '1 order: insufficient subaccount balance'])
	})
})

describe('one order', () => {
	test('v1beta1 amounts are in the chain’s units', async () => {
		const d = await say('injective.exchange.v1beta1.MsgCreateSpotLimitOrder', { order: order('0xspot', 'BUY', '0.000000000005140000', '874636000000000000000') })
		expect(read(d.summary)).toBe('Buy 874.636 INJ at 5.14 USDC on INJ/USDC')
		const perp = await say('injective.exchange.v1beta1.MsgCreateDerivativeLimitOrder', { order: order('0xperp', 'SELL_PO', '1568800000', '63.8', { margin: '12512860000' }) })
		expect(read(perp.summary)).toBe('Short 63.8 ETH at 1568.8 USDC on ETH/USDC PERP')
		expect(perp.rows.map((r) => [r.label, read(r.value)])).toContainEqual(['Margin', '12512.86 USDC at 8x'])
	})

	test('one that waits for a price starts with it', async () => {
		const d = await say('injective.exchange.v2.MsgCreateDerivativeLimitOrder', { order: order('0xperp', 'TAKE_SELL', '1690', '2', { margin: '0', trigger_price: '1700' }) })
		expect([d.title, read(d.summary)]).toEqual(['Take profit', 'Take profit at 1700 USDC: close long 2 ETH at 1690 USDC on ETH/USDC PERP'])
	})
})
