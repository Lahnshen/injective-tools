// Describers for the exchange's order messages, v1beta1 and v2: create (spot, derivative, binary options; limit and
// market), cancel, batch create, batch cancel and batch update. These are the busiest messages on Injective (bots, often
// inside an authz MsgExec), so a description awaits only the markets it names (cached, in parallel) and nothing else.
//
// Words: spot and binary options orders buy and sell ('Limit buy', "Buy 0.5 INJ at 5.06 USDT on INJ/USDT"); derivative
// orders go long and short, and a zero margin makes them reduce-only, which closes a position ('Limit close long',
// 'Stop loss', 'Take profit'): exchange-orders-words.ts. A batch's orders are a table (exchange-orders-tables.ts); a batch
// of one reads as that order. Units: exchange-orders-units.ts. Outcomes: exchange-orders-events.ts.
import { blockPath } from '../links'
import { failReason } from './exchange-orders-events'
import { addDec, divDec, isZero, mulDec, readOrder, subaccountIdOf, type Family, type Order, type Units } from './exchange-orders-units'
import { orderTable, type Orders, type Said } from './exchange-orders-tables'
import {
	capitalize,
	envFor,
	flavorsOf,
	leverage,
	matchCancelFail,
	matchCancelled,
	matchCreated,
	orderLabel,
	orderWords,
	quantityPart,
	quotePart,
	readCancel,
	removedSize,
	sentence,
	shownIn,
	waits,
	type Cancel,
	type Env,
	type MarketRef,
	type Shown,
} from './exchange-orders-words'
import { address, badge, id, link, list, market, note, obj, row, rows, str, subaccount, text, value } from './parts'
import type { Description, DetailRow, MsgSpec, Part, SpecMap, Value } from './types'

const count = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`
const asValue = (v: unknown): Value | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Value) : undefined)

const unknownMarketRow = (s: Shown) => !s.human && row('Note', badge('Unknown market'), text(' values as sent'))

// --- One order, one cancel -----------------------------------------------------------------------------------------------

/** An atomic order's fills: total and average price, from the execution events. */
function fillRows(raw: Order, s: Shown, sub: string, env: Env): DetailRow[] {
	if (!raw.type.endsWith('_ATOMIC') || !env.outcome) return []
	const mine = env.outcome.fills.filter((f) => f.marketId === raw.marketId && f.subaccountId === sub)
	if (!mine.length) return []
	let total = '0'
	let notional = '0'
	for (const f of mine) {
		total = addDec(total, f.quantity) ?? total
		notional = addDec(notional, mulDec(f.quantity, f.price) ?? '0') ?? notional
	}
	const average = divDec(notional, total) ?? '0'
	const filled = shownIn({ ...raw, quantity: total, price: average, margin: '', triggerPrice: '' }, mine[0].units, s.family, env.markets)
	return rows(row('Filled', quantityPart(filled, filled.o.quantity)), row('Average price', quotePart(filled, filled.o.price)))
}

function orderDescription(raw: Order, family: Family, isMarket: boolean, env: Env): Description {
	const s = shownIn(raw, env.units, family, env.markets)
	const o = s.o
	const sub = subaccountIdOf(raw.subaccountId, env.sender)
	const created = matchCreated(raw, s, sub, env)
	const total = family === 'spot' && !isMarket && s.human && s.m ? mulDec(o.price, o.quantity) : undefined
	const lev = family === 'derivative' && !isZero(o.margin) ? leverage(o) : undefined
	const flavors = flavorsOf(o, family)
	const expires = !isZero(raw.expirationBlock) && /^\d+$/.test(raw.expirationBlock) ? raw.expirationBlock : ''
	return {
		title: orderLabel(raw, family, isMarket),
		summary: sentence(orderWords(s, isMarket)),
		rows: rows(
			isMarket && row('Worst price', quotePart(s, o.price)),
			total !== undefined && row('Total', quotePart(s, total)),
			family !== 'spot' && !isZero(o.margin) && row('Margin', quotePart(s, o.margin), !!lev && note(` at ${lev}`)),
			!!flavors && row('Type', value(flavors)),
			...fillRows(raw, s, sub, env),
			!!sub && row('Subaccount', subaccount(sub)),
			!!expires && row('Expires at block', link(blockPath(expires), Number(expires).toLocaleString('en-US'))),
			!!raw.feeRecipient && raw.feeRecipient !== env.sender && row('Fee recipient', address(raw.feeRecipient)),
			created && row('Order', id(created.hash)),
			!!raw.cid && row('Client order id', id(raw.cid)),
			unknownMarketRow(s),
		),
	}
}

/**
 * "Cancel order: sell 0.037 INJ at 28 USDC on INJ/USDC" when the events say which one it was, else "Cancel order
 * 0x12ab…ef on INJ/USDC"; and whether it was there.
 */
function cancelDescription(c: Cancel, family: Family, env: Env): Description {
	const removed = matchCancelled(c, env)
	const failed = matchCancelFail(c, env)
	const s = removed && shownIn(removed.order, removed.units, family, env.markets)
	const flavors = s && flavorsOf(s.o, family)
	const size = removed ? removedSize(removed, family, env) : []
	const sub = subaccountIdOf(c.subaccountId, env.sender)
	// A cancel by client id: the events give the hash.
	const hash = c.hash || removed?.hash
	return {
		title: 'Cancel order',
		summary: s ? [text(waits(s.o) ? 'Cancel ' : 'Cancel order: '), ...orderWords(s, false)] : [text('Cancel order '), id(c.hash || c.cid || '?'), text(' on '), market(c.marketId)],
		rows: rows(
			failed && row('Result', badge('Not cancelled', 'warning'), text(` ${failed.reason}`)),
			// Part of it had filled.
			size.length > 1 && row('Unfilled', size),
			!!flavors && row('Type', value(flavors)),
			!!sub && row('Subaccount', subaccount(sub)),
			!!hash && !!s && row('Order', id(hash)),
			!!c.cid && (!!c.hash || !!s) && row('Client order id', id(c.cid)),
			s && unknownMarketRow(s),
		),
	}
}

function createSpec(family: Family, isMarket: boolean, units: Units): MsgSpec {
	return {
		label: (v) => orderLabel(readOrder(obj(v, 'order')), family, isMarket),
		describe: async (v, ctx) => {
			const order = readOrder(obj(v, 'order'))
			const env = await envFor(ctx, units, str(v, 'sender'), [{ id: order.marketId, family }])
			return orderDescription(order, family, isMarket, env)
		},
	}
}

function cancelSpec(family: Family, units: Units): MsgSpec {
	return {
		label: 'Cancel order',
		describe: async (v, ctx) => {
			const c = readCancel(v)
			const env = await envFor(ctx, units, str(v, 'sender'), [{ id: c.marketId, family }])
			return cancelDescription(c, family, env)
		},
	}
}

// --- Batches -------------------------------------------------------------------------------------------------------------

/** ' on INJ/USDT', ' on INJ/USDT and ETH/USDT', ' on INJ/USDT and 3 more markets'. */
function onMarkets(ids: string[]): Part[] {
	const unique = [...new Set(ids.filter(Boolean))]
	if (!unique.length) return []
	if (unique.length === 1) return [text(' on '), market(unique[0])]
	if (unique.length === 2) return [text(' on '), market(unique[0]), text(' and '), market(unique[1])]
	return [text(' on '), market(unique[0]), text(` and ${unique.length - 1} more markets`)]
}

/** The one value every entry shares, or undefined when they differ (or there are none). */
function shared(values: string[]): string | undefined {
	const set = new Set(values)
	return set.size === 1 ? [...set][0] || undefined : undefined
}

/** The only order or cancel of a batch that holds just one (bots send every order in a batch). */
function single({ place, cancels, cancelAll }: Orders) {
	const orders = place.flatMap((l) => l.orders.map((order) => ({ order, family: l.family, isMarket: l.isMarket })))
	const off = cancels.flatMap((l) => l.cancels.map((cancel) => ({ cancel, family: l.family })))
	if (orders.length + off.length !== 1 || cancelAll.length) return
	return orders[0] ? { ...orders[0], cancel: undefined } : off[0]
}

/** What a batch is called: `many`, or what its only order is. */
function batchTitle(orders: Orders, many: string): string {
	const only = single(orders)
	return !only ? many : only.cancel ? 'Cancel order' : orderLabel(only.order, only.family, only.isMarket)
}

/** `subaccount`: whose orders the cancel-alls take off. */
type Batch = Orders & { title: string; lead: string; subaccount?: string }

/** What a batch did: the sentence with its counts, what its orders share, then the orders. */
function batchDescription(batch: Batch, env: Env): Description {
	const only = single(batch)
	if (only) return only.cancel ? cancelDescription(only.cancel, only.family, env) : orderDescription(only.order, only.family, only.isMarket, env)

	const orders = batch.place.flatMap((l) => l.orders.map((o) => ({ o, family: l.family })))
	const cancels = batch.cancels.flatMap((l) => l.cancels)
	const sub = shared([...orders.map(({ o }) => subaccountIdOf(o.subaccountId, env.sender)), ...cancels.map((c) => subaccountIdOf(c.subaccountId, env.sender)), ...(batch.cancelAll.length ? [batch.subaccount ?? ''] : [])])
	const fee = shared(orders.map(({ o }) => o.feeRecipient))
	const flavor = shared(orders.map(({ o, family }) => flavorsOf(o, family)))
	const marketIds = [...orders.map(({ o }) => o.marketId), ...cancels.map((c) => c.marketId), ...batch.cancelAll.map((m) => m.id)]
	const said: Said = { market: new Set(marketIds).size === 1, flavor: !!flavor, account: !!sub }

	const groups = orderTable(batch, said, env)
	// An order the chain refused has its reason in its row when it can be told apart (by its client id).
	const failed = (env.outcome?.failed ?? []).filter((f) => !env.used.has(f))
	return {
		title: batch.title,
		summary: [text(batch.lead), ...onMarkets(marketIds)],
		rows: rows(
			!!flavor && row('Type', value(flavor)),
			failed.length > 0 && row('Failed', value(count(failed.length, 'order')), text(`: ${[...new Set(failed.map((f) => failReason(f.code)))].join(', ')}`)),
			batch.cancelAll.length > 0 && !!env.outcome && !env.outcome.cancelled.length && row('Cancelled', value('None were open')),
			batch.cancelAll.length > 2 && row('Cancel all on', batch.cancelAll.flatMap((m, i) => [...(i ? [text(', ')] : []), market(m.id)])),
			!!sub && row('Subaccount', subaccount(sub)),
			!!fee && fee !== env.sender && row('Fee recipient', address(fee)),
		),
		groups,
	}
}

const refsOf = ({ place, cancels, cancelAll }: Orders): MarketRef[] => [
	...place.flatMap((l) => l.orders.map((o) => ({ id: o.marketId, family: l.family }))),
	...cancels.flatMap((l) => l.cancels.map((c) => ({ id: c.marketId, family: l.family }))),
	...cancelAll,
]

const readOrders = (v: Value, key: string) => list(v, key).map((o) => readOrder(asValue(o)))
const readCancels = (v: Value, key: string) => list(v, key).map((c) => readCancel(asValue(c)))

const FAMILY_WORDS: Record<Family, string> = { spot: 'spot', derivative: 'derivative', binary: 'binary options' }

function batchCreateSpec(family: Family, units: Units): MsgSpec {
	const read = (v: Value): Orders => ({ place: [{ family, isMarket: false, orders: readOrders(v, 'orders') }], cancels: [], cancelAll: [] })
	return {
		label: (v) => batchTitle(read(v), 'Place orders'),
		describe: async (v, ctx) => {
			const batch = read(v)
			const env = await envFor(ctx, units, str(v, 'sender'), refsOf(batch))
			return batchDescription({ ...batch, title: `Place ${FAMILY_WORDS[family]} orders`, lead: `Place ${count(batch.place[0]!.orders.length, 'order')}` }, env)
		},
	}
}

function batchCancelSpec(family: Family, units: Units): MsgSpec {
	const read = (v: Value): Orders => ({ place: [], cancels: [{ family, cancels: readCancels(v, 'data') }], cancelAll: [] })
	return {
		label: (v) => batchTitle(read(v), 'Cancel orders'),
		describe: async (v, ctx) => {
			const batch = read(v)
			const env = await envFor(ctx, units, str(v, 'sender'), refsOf(batch))
			return batchDescription({ ...batch, title: `Cancel ${FAMILY_WORDS[family]} orders`, lead: `Cancel ${count(batch.cancels[0]!.cancels.length, 'order')}` }, env)
		},
	}
}

/** MsgBatchUpdateOrders' lists. */
function batchLists(v: Value): Orders {
	const all = (key: string, family: Family) => list(v, key).map((id) => ({ id: String(id), family }))
	return {
		place: [
			{ family: 'spot', isMarket: false, orders: readOrders(v, 'spot_orders_to_create') },
			{ family: 'spot', isMarket: true, orders: readOrders(v, 'spot_market_orders_to_create') },
			{ family: 'derivative', isMarket: false, orders: readOrders(v, 'derivative_orders_to_create') },
			{ family: 'derivative', isMarket: true, orders: readOrders(v, 'derivative_market_orders_to_create') },
			{ family: 'binary', isMarket: false, orders: readOrders(v, 'binary_options_orders_to_create') },
			{ family: 'binary', isMarket: true, orders: readOrders(v, 'binary_options_market_orders_to_create') },
		],
		cancels: [
			{ family: 'spot', cancels: readCancels(v, 'spot_orders_to_cancel') },
			{ family: 'derivative', cancels: readCancels(v, 'derivative_orders_to_cancel') },
			{ family: 'binary', cancels: readCancels(v, 'binary_options_orders_to_cancel') },
		],
		cancelAll: [...all('spot_market_ids_to_cancel_all', 'spot'), ...all('derivative_market_ids_to_cancel_all', 'derivative'), ...all('binary_options_market_ids_to_cancel_all', 'binary')],
	}
}

/** How many it places and cancels one by one, and on how many markets it cancels all. */
const batchCounts = ({ place, cancels, cancelAll }: Orders) => ({
	place: place.reduce((n, l) => n + l.orders.length, 0),
	cancel: cancels.reduce((n, l) => n + l.cancels.length, 0),
	cancelAll: cancelAll.length,
})

function batchUpdateLabel(orders: Orders): string {
	const { place, cancel, cancelAll } = batchCounts(orders)
	return batchTitle(orders, place && !cancel && !cancelAll ? 'Place orders' : !place && (cancel || cancelAll) ? 'Cancel orders' : 'Update orders')
}

/** "Place 4 orders and cancel 3", "Cancel all orders". */
function batchUpdateLead(orders: Orders): string {
	const { place, cancel, cancelAll } = batchCounts(orders)
	const pieces: string[] = []
	if (place) pieces.push(`place ${count(place, 'order')}`)
	if (cancel) pieces.push(place ? `cancel ${cancel}` : `cancel ${count(cancel, 'order')}`)
	if (cancelAll) pieces.push(pieces.length ? 'cancel all' : 'cancel all orders')
	return pieces.length ? capitalize(pieces.length === 1 ? pieces[0]! : `${pieces.slice(0, -1).join(', ')} and ${pieces.at(-1)}`) : 'Update no orders'
}

function batchUpdateSpec(units: Units): MsgSpec {
	return {
		label: (v) => batchUpdateLabel(batchLists(v)),
		describe: async (v, ctx) => {
			const sender = str(v, 'sender')
			const batch = batchLists(v)
			const env = await envFor(ctx, units, sender, refsOf(batch))
			return batchDescription({ ...batch, title: batchUpdateLabel(batch), lead: batchUpdateLead(batch), subaccount: subaccountIdOf(str(v, 'subaccount_id'), sender) }, env)
		},
	}
}

// --- The spec map --------------------------------------------------------------------------------------------------------

function specsFor(version: 'v1beta1' | 'v2'): SpecMap {
	const units: Units = version === 'v2' ? 'human' : 'chain'
	const byName: SpecMap = {
		MsgCreateSpotLimitOrder: createSpec('spot', false, units),
		MsgCreateSpotMarketOrder: createSpec('spot', true, units),
		MsgCreateDerivativeLimitOrder: createSpec('derivative', false, units),
		MsgCreateDerivativeMarketOrder: createSpec('derivative', true, units),
		MsgCreateBinaryOptionsLimitOrder: createSpec('binary', false, units),
		MsgCreateBinaryOptionsMarketOrder: createSpec('binary', true, units),
		MsgCancelSpotOrder: cancelSpec('spot', units),
		MsgCancelDerivativeOrder: cancelSpec('derivative', units),
		MsgCancelBinaryOptionsOrder: cancelSpec('binary', units),
		MsgBatchCreateSpotLimitOrders: batchCreateSpec('spot', units),
		MsgBatchCreateDerivativeLimitOrders: batchCreateSpec('derivative', units),
		MsgBatchCancelSpotOrders: batchCancelSpec('spot', units),
		MsgBatchCancelDerivativeOrders: batchCancelSpec('derivative', units),
		MsgBatchCancelBinaryOptionsOrders: batchCancelSpec('binary', units),
		MsgBatchUpdateOrders: batchUpdateSpec(units),
	}
	return Object.fromEntries(Object.entries(byName).map(([name, spec]) => [`injective.exchange.${version}.${name}`, spec]))
}

export const specs: SpecMap = { ...specsFor('v1beta1'), ...specsFor('v2') }
