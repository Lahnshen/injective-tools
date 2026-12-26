// A batch's orders as one table, whatever kinds of market they're on: what it placed, then what it cancelled, a row each;
// what the chain refused stands apart, with the reason.
import { failReason, type EventOrder } from './exchange-orders-events'
import { isZero, subaccountIdOf, type Family, type Order } from './exchange-orders-units'
import { capitalize, flavorsOf, leverage, matchCancelFail, matchCancelled, matchCreated, matchFailure, orderLabel, quantityPart, quotePart, removedSize, shownIn, waits, type Cancel, type Env, type MarketRef, type Shown } from './exchange-orders-words'
import { subaccountOwner } from './lookups'
import { id, market, note, text, value } from './parts'
import type { Column, Group, Part } from './types'

/** What a batch asks for. `cancelAll`: every order of a kind on a market. */
export type Orders = { place: { family: Family; isMarket: boolean; orders: Order[] }[]; cancels: { family: Family; cancels: Cancel[] }[]; cancelAll: MarketRef[] }

const COLUMNS: Column[] = [
	{ label: 'Side' },
	{ label: 'Market', narrow: { under: 'Side' } },
	{ label: 'Size', end: true },
	{ label: 'Price', end: true, narrow: { under: 'Size' } },
	{ label: 'Margin', end: true, narrow: 'drop' },
	{ label: 'Account', end: true, narrow: 'drop' },
	{ label: 'Result', end: true, narrow: { under: 'Side' } },
	{ label: 'Order', end: true, narrow: 'drop' },
]

/** A row without its last cell, the order's id: its hash and the id its client gave it, whichever is known. `failed`: the chain refused it. */
type Row = { cells: Part[][]; hash: string; cid: string; failed?: boolean }

/** What the rows leave out because the message's sentence or its rows say it once for all: the market, the kind of order. */
export type Said = { market: boolean; flavor: boolean; account: boolean }

/** 'Buy' in the buyers' colour, 'Take profit' with the price it waits for, 'Market sell'; then what kind of order it is. */
function side(s: Shown, isMarket: boolean, said: Said): Part[] {
	const label = orderLabel(s.o, s.family, isMarket).replace(/^Limit /, '')
	const flavors = said.flavor ? '' : flavorsOf(s.o, s.family)
	return [value(capitalize(label), { tone: s.o.isBuy ? 'long' : 'short' }), ...(waits(s.o) ? [text(' at '), quotePart(s, s.o.triggerPrice)] : []), ...(flavors ? [note(` ${flavors}`)] : [])]
}

/** A derivative order's margin and its leverage; nothing for one that takes none. */
function marginOf(s: Shown): Part[] {
	if (s.family === 'spot' || isZero(s.o.margin)) return []
	const lev = s.family === 'derivative' ? leverage(s.o) : undefined
	return [quotePart(s, s.o.margin), ...(lev ? [note(` ${lev}`)] : [])]
}

const account = (sub: string): Part[] => {
	const owned = subaccountOwner(sub)
	return owned ? [value(String(owned.index))] : []
}

/** What the batch placed (or, in a failed transaction, would have). */
const placed = (batch: Orders, said: Said, env: Env): Row[] =>
	batch.place.flatMap(({ family, isMarket, orders }) =>
		orders.map((raw) => {
			const s = shownIn(raw, env.units, family, env.markets)
			const { o } = s
			const sub = subaccountIdOf(raw.subaccountId, env.sender)
			const created = matchCreated(raw, s, sub, env)
			const failure = matchFailure(raw, env)
			const cells = [
				side(s, isMarket, said),
				said.market ? [] : [market(raw.marketId)],
				[quantityPart(s, o.quantity)],
				// A market order carries the worst price it takes.
				[...(isMarket ? [note(o.isBuy ? 'up to ' : 'down to ')] : []), quotePart(s, o.price)],
				marginOf(s),
				said.account ? [] : account(sub),
				failure ? [text(capitalize(failReason(failure.code)))] : [],
			]
			return { cells, hash: created?.hash ?? '', cid: raw.cid, failed: !!failure }
		}),
	)

/** What the batch cancelled: order by order, then what its cancel-alls took off, as the events say. */
function cancelled(batch: Orders, said: Said, env: Env): Row[] {
	const removed = (e: EventOrder, family: Family, cid = ''): Row => {
		const s = shownIn(e.order, e.units, family, env.markets)
		const sub = subaccountIdOf(e.order.subaccountId, env.sender)
		const cells = [side(s, false, { ...said, flavor: true }), said.market ? [] : [market(e.order.marketId)], removedSize(e, family, env), [quotePart(s, s.o.price)], marginOf(s), said.account ? [] : account(sub), []]
		return { cells, hash: e.hash, cid: cid || e.order.cid }
	}
	const rows = batch.cancels.flatMap(({ family, cancels }) =>
		cancels.map((c): Row => {
			const e = matchCancelled(c, env)
			if (e) return removed(e, family, c.cid)
			// Nothing says what a cancel that failed was about: the reason stands where its side would.
			const fail = matchCancelFail(c, env)
			const cells = [fail ? [text(capitalize(fail.reason))] : [], said.market ? [] : [market(c.marketId)], [], [], [], said.account ? [] : account(subaccountIdOf(c.subaccountId, env.sender)), []]
			return { cells, hash: c.hash, cid: c.cid, failed: !!fail }
		}),
	)
	// The one-by-one cancels have claimed theirs: a cancel-all took the rest.
	for (const e of env.outcome?.cancelled ?? []) {
		const from = env.used.has(e) ? undefined : batch.cancelAll.find((m) => m.id === e.order.marketId)
		if (from) rows.push(removed(e, from.family))
	}
	return rows
}

/** A batch's orders as a table; [] when nothing says which they are. */
export function orderTable(batch: Orders, said: Said, env: Env): Group[] {
	const place = placed(batch, said, env)
	const cancel = cancelled(batch, said, env)
	const rows = [...place, ...cancel]
	if (!rows.length) return []
	// A refused order that nothing tells apart (no client id) is still among the placed ones: they're only "Orders" then.
	const unclear = env.outcome?.failed.some((f) => !env.used.has(f))
	const parts = [
		{ label: !env.outcome ? 'To place' : unclear ? 'Orders' : 'Placed', rows: place.filter((r) => !r.failed) },
		{ label: 'Not placed', rows: place.filter((r) => r.failed) },
		{ label: env.outcome ? 'Cancelled' : 'To cancel', rows: cancel.filter((r) => !r.failed) },
		{ label: 'Not cancelled', rows: cancel.filter((r) => r.failed) },
	]
	// Ids of one kind: the hashes; the ids their client gave them when an order's hash isn't known (many get it with the
	// block, not in the transaction).
	const own = rows.some((r) => !r.hash) && rows.every((r) => r.cid)
	const idOf = ({ hash, cid }: Row): Part[] => {
		const shown = own ? cid : hash || cid
		return shown ? [id(shown, { title: hash && cid ? `Order ${hash}\nClient order id ${cid}` : undefined })] : []
	}
	const columns = COLUMNS.map((c) => (own && c.label === 'Order' ? { ...c, label: 'Client order id' } : c))
	return [{ table: { columns, sections: parts.map((p) => ({ label: p.label, rows: p.rows.map((r) => [...r.cells, idOf(r)]) })) } }]
}
