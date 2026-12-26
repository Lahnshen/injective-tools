// What an exchange order message did, read from its typed events: the orders that rested on the book (with their
// hashes), the orders that failed inside a batch and why, the orders cancelled (with what they were), the cancels that
// failed, and the fills of atomic orders. Since the v2 upgrade the chain emits every exchange event twice, as
// injective.exchange.v2.X (whole units) and injective.exchange.v1beta1.X (chain units); older transactions have only
// the v1beta1 one. Attribute values are JSON.
import type { ExplorerEvent } from '../api'
import { readOrder, type Order, type Units } from './exchange-orders-units'
import type { Value } from './types'

type Attrs = Record<string, unknown>

function attrsOf(e: ExplorerEvent): Attrs {
	const out: Attrs = {}
	for (const a of e.attributes ?? []) {
		try {
			out[a.key] = JSON.parse(a.value)
		} catch {
			out[a.key] = a.value
		}
	}
	return out
}

/** The events named `name` (e.g. 'EventNewSpotOrders'): the v2 copies when there are any, the v1beta1 ones otherwise. */
function typed(events: ExplorerEvent[], name: string): { units: Units; attrs: Attrs }[] {
	const pick = (version: string, units: Units) =>
		events.filter((e) => e.type === `injective.exchange.${version}.${name}`).map((e) => ({ units, attrs: attrsOf(e) }))
	const v2 = pick('v2', 'human')
	return v2.length ? v2 : pick('v1beta1', 'chain')
}

const asObj = (v: unknown): Value | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Value) : undefined)
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const asStr = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Hashes and subaccount ids come base64-encoded in some events and 0x-hex in others: 0x-hex, lowercase, always. */
export function toHex(s: string): string {
	if (!s) return ''
	if (/^0x[0-9a-fA-F]*$/.test(s)) return s.toLowerCase()
	// Some clients send a message's order hash without its 0x (base64 of 32 bytes is 44 characters, never 64).
	if (/^[0-9a-fA-F]{64}$/.test(s)) return `0x${s.toLowerCase()}`
	try {
		const bin = atob(s)
		let hex = '0x'
		for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0')
		return hex
	} catch {
		return s
	}
}

/** An order an event carries, with its hash and, for cancels, what was still unfilled. */
export type EventOrder = { order: Order; units: Units; hash: string; fillable: string; conditional: boolean }

function eventOrder(v: unknown, units: Units, marketId: string, conditional = false, hash = ''): EventOrder | undefined {
	const o = asObj(v)
	if (!o) return
	return { order: readOrder(o, marketId), units, hash: toHex(hash || asStr(o.order_hash)), fillable: asStr(o.fillable), conditional }
}

const defined = <T>(x: T | undefined): x is T => x !== undefined

/** Orders the message put on the book: post-only and other resting limit orders, and conditional (stop/take) orders. */
export function newOrders(events: ExplorerEvent[]): EventOrder[] {
	const resting = ['EventNewSpotOrders', 'EventNewDerivativeOrders'].flatMap((name) =>
		typed(events, name).flatMap(({ units, attrs }) =>
			[...asList(attrs.buy_orders), ...asList(attrs.sell_orders)].map((o) => eventOrder(o, units, asStr(attrs.market_id))),
		),
	)
	const conditional = typed(events, 'EventNewConditionalDerivativeOrder').map(({ units, attrs }) =>
		eventOrder(attrs.order, units, asStr(attrs.market_id), true, asStr(attrs.hash)),
	)
	return [...resting, ...conditional].filter(defined)
}

/** Orders the message cancelled, as they were (price, quantity, what was unfilled). */
export function cancelledOrders(events: ExplorerEvent[]): EventOrder[] {
	const spot = typed(events, 'EventCancelSpotOrder').map(({ units, attrs }) => eventOrder(attrs.order, units, asStr(attrs.market_id)))
	const derivative = typed(events, 'EventCancelDerivativeOrder').map(({ units, attrs }) =>
		eventOrder(attrs.limit_order ?? asObj(attrs.market_order_cancel)?.market_order, units, asStr(attrs.market_id)),
	)
	const conditional = typed(events, 'EventCancelConditionalDerivativeOrder').map(({ units, attrs }) =>
		eventOrder(attrs.limit_order ?? attrs.market_order, units, asStr(attrs.market_id), true),
	)
	return [...spot, ...derivative, ...conditional].filter(defined)
}

/** An order a batch could not place: its hash, its client id and the exchange module's error code. */
export type Failure = { hash: string; cid: string; code: number }

export function failedOrders(events: ExplorerEvent[]): Failure[] {
	return typed(events, 'EventOrderFail').flatMap(({ attrs }) => {
		const hashes = asList(attrs.hashes)
		const cids = asList(attrs.cids)
		return asList(attrs.flags).map((code, i) => ({ hash: toHex(asStr(hashes[i])), cid: asStr(cids[i]), code: Number(code) }))
	})
}

/** A cancel a batch could not do (the order was already filled or cancelled, mostly). */
export type CancelFailure = { marketId: string; hash: string; cid: string; reason: string }

export function failedCancels(events: ExplorerEvent[]): CancelFailure[] {
	return typed(events, 'EventOrderCancelFail').map(({ attrs }) => ({
		marketId: asStr(attrs.market_id),
		hash: toHex(asStr(attrs.order_hash)),
		cid: asStr(attrs.cid),
		reason: cancelFailReason(asStr(attrs.description)),
	}))
}

function cancelFailReason(description: string): string {
	// "Invalid order identifier string": no open order has the client id it was asked to cancel.
	if (/doesn'?t exist|not found|is nil|invalid order identifier/i.test(description)) return 'not on the book'
	return description.trim() || 'not cancelled'
}

/** One trade of an execution event, for an atomic order's fills. */
export type Fill = { marketId: string; subaccountId: string; quantity: string; price: string; units: Units }

export function fills(events: ExplorerEvent[]): Fill[] {
	const spot = typed(events, 'EventBatchSpotExecution').flatMap(({ units, attrs }) =>
		asList(attrs.trades).map((t) => {
			const o = asObj(t)
			return { marketId: asStr(attrs.market_id), subaccountId: toHex(asStr(o?.subaccount_id)), quantity: asStr(o?.quantity), price: asStr(o?.price), units }
		}),
	)
	const derivative = typed(events, 'EventBatchDerivativeExecution').flatMap(({ units, attrs }) =>
		asList(attrs.trades).map((t) => {
			const o = asObj(t)
			const delta = asObj(o?.position_delta)
			return {
				marketId: asStr(attrs.market_id),
				subaccountId: toHex(asStr(o?.subaccount_id)),
				quantity: asStr(delta?.execution_quantity),
				price: asStr(delta?.execution_price),
				units,
			}
		}),
	)
	return [...spot, ...derivative].filter((f) => f.quantity && f.price)
}

// The exchange module's error codes (injective-core exchange/types/errors.go, as @injectivelabs/exceptions lists them)
// that an order inside a batch fails with, in a few words.
const FAIL_REASONS: Record<number, string> = {
	6: 'insufficient subaccount balance',
	8: 'position smaller than the order',
	16: 'invalid price',
	17: 'invalid quantity',
	19: 'order not found',
	24: 'no liquidity',
	25: 'no liquidity within the worst price',
	26: 'insufficient margin',
	28: 'no position to reduce',
	29: 'reduce-only order in the position’s direction',
	30: 'price beyond the bankruptcy price',
	32: 'invalid trigger price',
	36: 'invalid margin',
	37: 'too many orders on one side',
	38: 'market order already placed this block',
	39: 'conditional market order already exists',
	41: 'market not active',
	59: 'post-only order would cross the book',
	60: 'order type not allowed here',
	95: 'insufficient funds',
	96: 'exchange in post-only mode',
	97: 'client order id already used',
	98: 'invalid client order id',
	99: 'wrong closing direction',
	100: 'below the minimum order value',
	101: 'stale oracle price',
	107: 'invalid expiration block',
	112: 'open interest cap reached',
	116: 'too many cross-margin spot orders',
	125: 'too many isolated markets',
	129: 'too many orders for this address',
}

export const failReason = (code: number) => FAIL_REASONS[code] ?? `error code ${code}`
