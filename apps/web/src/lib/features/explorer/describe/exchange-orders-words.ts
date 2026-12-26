// An exchange order in words, for the messages that place and cancel them one by one (exchange-orders.ts) and by the batch
// (exchange-orders-tables.ts): what a description needs to know first (the markets, the message's units, its outcome), then
// the order's action, size, price and id.
import type { DescribeContext, Part, Value } from './types'
import { cancelledOrders, failedCancels, failedOrders, fills, newOrders, toHex, type CancelFailure, type EventOrder, type Failure, type Fill } from './exchange-orders-events'
import { canon, divDec, humanize, isZero, mulDec, sameDec, typeFlavors, type Family, type Order, type Units } from './exchange-orders-units'
import { baseSymbol, marketInfo, type MarketInfo } from './lookups'
import { fmtDec, humanAmount, market, price, str, text, value } from './parts'

// --- The markets, the message's units, its outcome ------------------------------------------------------------------------

export type Markets = Map<string, MarketInfo | undefined>

/** A market a message names, and the kind it says it is. */
export type MarketRef = { id: string; family: Family }

/** Every market a message names, looked up in parallel; a market the indexer doesn't know maps to undefined. */
async function loadMarkets(refs: MarketRef[]): Promise<Markets> {
	const unique = [...new Map(refs.filter((r) => r.id).map((r) => [r.id, r.family]))]
	return new Map(await Promise.all(unique.map(async ([id, family]) => [id, await marketInfo(id, family === 'spot' ? 'spot' : undefined).catch(() => undefined)] as const)))
}

/** What the message did, from its events; undefined for a failed transaction (it has none). */
type Outcome = { created: EventOrder[]; cancelled: EventOrder[]; failed: Failure[]; cancelFails: CancelFailure[]; fills: Fill[] }

function outcomeOf(ctx: DescribeContext): Outcome | undefined {
	if (ctx.tx.code !== 0 || !ctx.events.length) return
	const e = ctx.events
	return { created: newOrders(e), cancelled: cancelledOrders(e), failed: failedOrders(e), cancelFails: failedCancels(e), fills: fills(e) }
}

export type Env = {
	/** The message's units: v2 'human', v1beta1 'chain'. */
	units: Units
	sender: string
	markets: Markets
	outcome?: Outcome
	/** Event entries already matched to an order of this message, so two equal orders don't claim the same one. */
	used: Set<object>
}

export async function envFor(ctx: DescribeContext, units: Units, sender: string, refs: MarketRef[]): Promise<Env> {
	return { units, sender, markets: await loadMarkets(refs), outcome: outcomeOf(ctx), used: new Set() }
}

// --- An order in words ----------------------------------------------------------------------------------------------------

/** An order ready to show: in whole units when `human`, as sent otherwise (chain units of an unknown market). */
export type Shown = { o: Order; human: boolean; m?: MarketInfo; family: Family }

export function shownIn(raw: Order, units: Units, family: Family, markets: Markets): Shown {
	const m = markets.get(raw.marketId)
	const h = humanize(raw, units, family, m)
	if (!h) return { o: raw, human: false, m, family }
	// '0.020000000000000000' → '0.02': amounts go to the UI as they are.
	const o = { ...h, price: canon(h.price), quantity: canon(h.quantity), margin: canon(h.margin), triggerPrice: canon(h.triggerPrice) }
	return { o, human: true, m, family }
}

/** A plain number: grouped and trimmed when whole units, exact when chain units; the exact value on hover. */
const num = (x: string, human: boolean): Part => value(human ? fmtDec(x) : canon(x), { title: x })

export function quantityPart(s: Shown, quantity: string): Part {
	if (s.family === 'spot') return s.human && s.m?.baseDenom ? humanAmount(s.m.baseDenom, quantity) : num(quantity, s.human)
	// Derivative and binary options quantities are whole units in both versions.
	const unit = s.family === 'binary' ? 'contracts' : baseSymbol(s.m?.ticker ?? '')
	return value(fmtDec(quantity), { unit: unit || undefined, title: quantity })
}

/** A price, margin or total in the market's quote token. */
export const quotePart = (s: Shown, x: string): Part => (s.human && s.m ? price(humanAmount(s.m.quoteDenom, x)) : num(x, s.human))

/** A derivative order's direction: 'long', 'short', or for a reduce-only one the position it closes. */
const direction = (o: Order) => (isZero(o.margin) ? (o.isBuy ? 'close short' : 'close long') : o.isBuy ? 'long' : 'short')

const verbOf = (o: Order, family: Family) => (family === 'derivative' ? direction(o) : o.isBuy ? 'buy' : 'sell')

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The order's action for tables and titles: 'Limit buy', 'Market short', 'Limit close long', 'Stop loss'. */
export function orderLabel(o: Order, family: Family, isMarket: boolean): string {
	const style = isMarket ? 'Market' : 'Limit'
	if (family === 'derivative') {
		const stop = o.type.startsWith('STOP_')
		const take = o.type.startsWith('TAKE_')
		if (isZero(o.margin) && stop) return 'Stop loss'
		if (isZero(o.margin) && take) return 'Take profit'
		if (stop) return `Stop ${direction(o)}`
		if (take) return `Take profit ${direction(o)}`
	}
	return `${style} ${verbOf(o, family)}`
}

/** Waits for a price: a stop or a take-profit order. Others can carry a trigger price too (old clients set it); the chain ignores it. */
export const waits = (o: Order) => /^(STOP|TAKE)_/.test(o.type) && !isZero(o.triggerPrice)

/**
 * An order in a sentence, its first word in lower case: "buy 0.5 INJ at 5.06 USDT on INJ/USDT", "market close long 1.32 ETH
 * on ETH/USDT PERP"; one that waits for a price starts with it: "take profit at 5.6 USDC: close long 0.31 INJ on INJ/USDC PERP".
 */
export function orderWords(s: Shown, isMarket: boolean): Part[] {
	const verb = verbOf(s.o, s.family)
	const out: Part[] = []
	if (waits(s.o)) {
		const what = s.o.type.startsWith('TAKE_') ? 'take profit' : isZero(s.o.margin) ? 'stop loss' : 'stop'
		out.push(text(what), text(' at '), quotePart(s, s.o.triggerPrice), text(`: ${verb} `))
	} else out.push(text(`${isMarket ? `market ${verb}` : verb} `))
	out.push(quantityPart(s, s.o.quantity))
	if (!isMarket) out.push(text(' at '), quotePart(s, s.o.price))
	out.push(text(' on '), market(s.o.marketId))
	return out
}

/** The same with a capital: a sentence of its own. */
export function sentence([first, ...rest]: Part[]): Part[] {
	return first?.kind === 'text' ? [{ ...first, text: capitalize(first.text) }, ...rest] : first ? [first, ...rest] : []
}

/** What kind of order it is beyond buy or sell, in words: 'Post-only', 'Atomic'. A stop, a take profit and what closes a position say so themselves. */
export function flavorsOf(o: Order, family: Family): string {
	const out = typeFlavors(o.type).filter((f) => !waits(o) || (f !== 'Stop' && f !== 'Take profit'))
	if (family === 'binary' && isZero(o.margin)) out.push('Reduce-only')
	return out.join(', ')
}

/** Notional ÷ margin, as the app writes leverage: '5x', '2.5x'. A ratio, so it holds in chain units too. */
export function leverage(o: Order): string | undefined {
	const notional = mulDec(o.price, o.quantity)
	const ratio = notional && divDec(notional, o.margin, 2)
	if (!ratio) return
	const n = Number(ratio)
	if (n < 0.1) return '<0.1x'
	return `${n >= 100 ? Math.round(n) : Number(n.toFixed(1))}x`
}

// --- An order and its events ----------------------------------------------------------------------------------------------

/** The order (as sent) in the units of an event entry, to compare them; undefined when it can't be put in them. */
const inUnits = (raw: Order, s: Shown, msgUnits: Units, units: Units): Order | undefined =>
	units === msgUnits ? raw : units === 'human' && s.human ? s.o : undefined

/** The resting (or conditional) order this order became, from the events: by client id, or by side, price and size. */
export function matchCreated(raw: Order, s: Shown, sub: string, env: Env): EventOrder | undefined {
	const hit = env.outcome?.created.find((e) => {
		if (env.used.has(e) || e.order.marketId !== raw.marketId || e.order.isBuy !== raw.isBuy) return false
		if (sub && e.order.subaccountId && e.order.subaccountId.toLowerCase() !== sub) return false
		if (raw.cid || e.order.cid) return raw.cid === e.order.cid
		const mine = inUnits(raw, s, env.units, e.units)
		return !!mine && sameDec(mine.price, e.order.price) && sameDec(mine.quantity, e.order.quantity)
	})
	if (hit) env.used.add(hit)
	return hit
}

/** Why a batch couldn't place this order; only orders with a client id can be told apart. */
export function matchFailure(raw: Order, env: Env): Failure | undefined {
	if (!raw.cid) return
	const hit = env.outcome?.failed.find((f) => !env.used.has(f) && f.cid === raw.cid)
	if (hit) env.used.add(hit)
	return hit
}

export type Cancel = { marketId: string; subaccountId: string; hash: string; cid: string }

export const readCancel = (v: Value | undefined): Cancel => ({
	marketId: str(v, 'market_id'),
	subaccountId: str(v, 'subaccount_id'),
	hash: toHex(str(v, 'order_hash')),
	cid: str(v, 'cid'),
})

/** The order a cancel removed, from the cancel events: by hash, or by client id on the same market. */
export function matchCancelled(c: Cancel, env: Env): EventOrder | undefined {
	const hit = env.outcome?.cancelled.find(
		(e) => !env.used.has(e) && ((!!c.hash && e.hash === c.hash) || (!!c.cid && e.order.cid === c.cid && e.order.marketId === c.marketId)),
	)
	if (hit) env.used.add(hit)
	return hit
}

export function matchCancelFail(c: Cancel, env: Env): CancelFailure | undefined {
	const hit = env.outcome?.cancelFails.find((f) => !env.used.has(f) && ((!!c.hash && f.hash === c.hash) || (!!c.cid && f.cid === c.cid)))
	if (hit) env.used.add(hit)
	return hit
}

/** A removed order's size: what was still on the book when part of it had filled ("0.3 of 1 INJ"), else all of it. */
export function removedSize(e: EventOrder, family: Family, env: Env): Part[] {
	const s = shownIn(e.order, e.units, family, env.markets)
	if (!e.fillable || sameDec(e.fillable, e.order.quantity)) return [quantityPart(s, s.o.quantity)]
	const left = shownIn({ ...e.order, quantity: e.fillable }, e.units, family, env.markets)
	return [value(s.human ? fmtDec(left.o.quantity) : left.o.quantity), text(' of '), quantityPart(s, s.o.quantity)]
}
