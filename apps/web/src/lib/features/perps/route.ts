// How the perps page trades, the way TrueCurrent's app does: through RFQ when TrueCurrent's makers quote the market,
// on the orderbook otherwise.
//
// - RFQ market order: the makers' quotes, accepted at once by the one-click session (rfq/desk). When no maker quotes,
//   nothing is sent: the page offers the orderbook instead, never on its own (another price, and a wallet signature).
// - RFQ limit order: quotes at or better than the limit fill now, and the contract rests the unfilled part on the
//   orderbook at the limit (unfilled_action, through the user's MsgBatchUpdateOrders grant). When no quote is usable,
//   the order goes on the orderbook as a plain limit order, signed by the wallet. A limit outside the band RFQ requests
//   may use goes straight to the orderbook.
// - Orderbook: MsgCreateDerivativeMarketOrder (worst price = best level ± slippage) or MsgCreateDerivativeLimitOrder,
//   margin from the leverage, signed by the wallet through broadcast().
//
// RFQ and orderbook fills land in the same positions: the default subaccount, which trades from the bank balance.
import type { Msgs } from '@injectivelabs/sdk-ts'
import { MARK_BAND } from '$lib/features/rfq/config'
import { decOf, num, str, type Dec } from '$lib/features/rfq/decimal'
import { trade } from '$lib/features/rfq/desk.svelte'
import { tierFor, type Pricing } from '$lib/features/rfq/pricing.svelte'
import { closeOrder, openOrder, type Direction, type Fill, type RfqOrder } from '$lib/features/rfq/quote'
import { progressText } from '$lib/features/rfq/status'
import { estimateFill, fetchBook, type Book } from '$lib/features/trade/book'
import { BigNumber, big, orderMargin, plain, toTick, ZERO } from '$lib/features/trade/math'
import { orderMsg, worstPrice } from '$lib/features/trade/orders'
import { broadcast } from '$lib/injective/tx'
import type { PerpMarket } from './markets'

export type Route = 'rfq' | 'book'
export type { Direction }

export type Ticket = {
	market: PerpMarket
	direction: Direction
	type: 'market' | 'limit'
	/** Human, on the quantity tick. */
	quantity: BigNumber
	/** A limit order's price, on the price tick. */
	limit?: BigNumber
	leverage: number
	slippageBps: number
	/** Only shrinks a position: no margin. */
	reduceOnly: boolean
	/** Set only for a position held in a subaccount other than the default one: it is closed from there. */
	subaccountId?: string
}

// A limit this close to the edge of the indexer's ±20% band goes to the orderbook: the indexer's mark can differ a
// little from the one the page shows.
const BAND = big(MARK_BAND).minus('0.01')

/** Whether RFQ may carry a limit at this price: within the band around the mark the indexer allows. */
const inBand = (price: BigNumber, mark: BigNumber) => price.minus(mark).abs().lte(mark.times(BAND))

/**
 * Where an order goes: RFQ for a market TrueCurrent quotes, unless the user chose the orderbook for this order, the
 * limit is outside RFQ's band, or the position is in another subaccount (RFQ trades the default one). Else the book.
 */
export function routeFor(market: PerpMarket, o: { forceBook?: boolean; limit?: BigNumber; mark?: BigNumber; subaccountId?: string } = {}): Route {
	if (!market.rfq || o.forceBook || o.subaccountId) return 'book'
	if (o.limit && o.mark && !inBand(o.limit, o.mark)) return 'book'
	return 'rfq'
}

export const toDec = (value: BigNumber): Dec => decOf(value.toFixed())
export const fromDec = (value: Dec): BigNumber => big(str(value))

/** The RFQ price for an order of this notional: its tier's ask for a long, bid for a short. */
export function tierPrice(pricing: Pricing | undefined, notionalUsd: number, direction: Direction): Dec | undefined {
	const tier = tierFor(pricing, notionalUsd)
	return tier && (direction === 'long' ? tier.ask : tier.bid)
}

/** The RFQ order for a ticket, priced at `indicative` (the limit, if any, is the worst price). */
function rfqOrder(t: Ticket, indicative: Dec, mark: Dec): RfqOrder | { error: string } {
	const rfq = t.market.rfq
	if (!rfq) return { error: 'TrueCurrent doesn’t quote this market' }
	const quantity = toDec(t.quantity)
	const limit = t.limit && toDec(t.limit)
	// Reducing a long sells: closeOrder takes the position's side.
	if (t.reduceOnly) return closeOrder(rfq, t.direction === 'short', quantity, indicative, mark, t.slippageBps, limit)
	return openOrder({ market: rfq, direction: t.direction, quantity, leverage: t.leverage, indicative, mark, slippageBps: t.slippageBps, limit })
}

/** Where a market order on the book fills, within the max slippage: its worst price and the average along the levels. */
export function bookFill(book: Book, t: Pick<Ticket, 'market' | 'direction' | 'quantity' | 'slippageBps'>) {
	const isBuy = t.direction === 'long'
	const levels = isBuy ? book.asks : book.bids
	if (!levels[0]) return undefined
	const worst = worstPrice(t.market, isBuy, levels[0].price, t.slippageBps)
	// A market order fills only up to its worst price; the rest is cancelled, so levels past it don't count.
	const reachable = levels.filter((l) => (isBuy ? l.price.lte(worst) : l.price.gte(worst)))
	const fill = estimateFill(reachable, t.quantity)
	return fill && { worst, ...fill }
}

export type Preview = {
	/** The price on offer: RFQ's indicative price for this size (its tier's), the book's average, or the limit. */
	quoted: BigNumber
	/** Where it should fill: the quoted price, or a limit better than it (which rests on the book until filled). */
	price: BigNumber
	/** The worst price the order carries: the price ± slippage, or the limit. */
	worst: BigNumber
	margin: BigNumber
	/** The taker fee at the worst price: held with the margin, the unused part comes back. */
	fee: BigNumber
	/** Margin + fee: what the balance must hold. */
	cost: BigNumber
	/** The orderbook within the max slippage can't fill all of it. */
	partial: boolean
}

/**
 * What an order would cost and where it should fill, or why it can't be placed. RFQ prices come from the pricing feed
 * (the mark when it has no tier); the orderbook's from `book`. `mark` is the chain's mark price: margins, and RFQ prices
 * until the feed has one.
 */
export function preview(t: Ticket, route: Route, data: { pricing?: Pricing; mark?: BigNumber; book?: Book }): Preview | { error: string } {
	const m = t.market
	// A limit order without its price would otherwise be priced as a market order on the RFQ route.
	if (t.type === 'limit' && !t.limit) return { error: 'Enter a price' }
	const feeOf = (worst: BigNumber) => t.quantity.times(worst).times(BigNumber.max(m.takerFeeRate, 0))

	if (route === 'rfq') {
		const mark = data.pricing?.mark ?? (data.mark && toDec(data.mark))
		if (!mark) return { error: 'Loading the price…' }
		const indicative = tierPrice(data.pricing, t.quantity.toNumber() * num(mark), t.direction) ?? mark
		if (t.reduceOnly && t.quantity.times(fromDec(indicative)).lt(m.minNotional)) return { error: `Minimum is ${plain(m.minNotional)} ${m.quoteSymbol}` }
		const order = rfqOrder(t, indicative, mark)
		if ('error' in order) return order
		const worst = big(order.worstPrice)
		const quoted = toTick(fromDec(indicative), m.priceTick, t.direction === 'long' ? 'up' : 'down')
		// A limit better than the quotes fills at the limit (on the book); one worse than them fills at the quotes.
		const price = !t.limit ? quoted : t.direction === 'long' ? BigNumber.min(t.limit, quoted) : BigNumber.max(t.limit, quoted)
		const margin = big(order.margin)
		const fee = feeOf(worst)
		return { quoted, price, worst, margin, fee, cost: margin.plus(fee), partial: false }
	}

	const isBuy = t.direction === 'long'
	let price: BigNumber
	let worst: BigNumber
	let partial = false
	if (t.type === 'limit') {
		if (!t.limit) return { error: 'Enter a price' }
		price = worst = t.limit
	} else {
		if (!data.book) return { error: 'Loading the orderbook…' }
		const fill = bookFill(data.book, t)
		// A close still goes out when that side of the book is empty, with the mark as its worst price: the chain then
		// says why it can't fill, rather than a button that does nothing.
		if (!fill && !(t.reduceOnly && data.mark)) return { error: 'No liquidity on this side' }
		worst = fill?.worst ?? worstPrice(m, isBuy, data.mark!, t.slippageBps)
		price = fill?.average ?? worst
		partial = !!fill && !fill.filled
	}
	if (t.quantity.times(worst).lt(m.minNotional)) return { error: `Minimum is ${plain(m.minNotional)} ${m.quoteSymbol}` }
	const margin = t.reduceOnly ? ZERO : orderMargin({ isBuy, price: worst, quantity: t.quantity, leverage: t.leverage, initialMarginRatio: m.initialMarginRatio, markPrice: data.mark })
	const fee = feeOf(worst)
	return { quoted: price, price, worst, margin, fee, cost: margin.plus(fee), partial }
}

/**
 * The orderbook message for a ticket (a market order reads the book first, for its worst price). Positions' Close all
 * sends one per position in one transaction.
 */
export async function bookMsg(t: Ticket, address: string, mark: BigNumber | undefined): Promise<Msgs> {
	const book = t.type === 'market' ? await fetchBook(t.market) : undefined
	const p = preview(t, 'book', { book, mark })
	if ('error' in p) throw new Error(`${p.error}.`)
	return orderMsg(t.market, {
		address,
		isBuy: t.direction === 'long',
		type: t.type,
		price: p.worst,
		quantity: t.quantity,
		margin: p.margin,
		subaccountId: t.subaccountId,
	})
}

export type Placed =
	/** RFQ: what the makers filled. `rested`: a limit's unfilled part now rests on the orderbook. */
	| { kind: 'filled'; fill: Fill; requested: string; txHash: string; rested: boolean }
	/** On the orderbook, signed by the wallet. `noQuotes`: an RFQ limit no maker filled. */
	| { kind: 'placed'; txHash: string; noQuotes: boolean }
	/** An RFQ market order no maker quoted: nothing was sent. */
	| { kind: 'no-quotes' }

/**
 * Sends the order by its route. RFQ needs the one-click session (rfq/desk); the orderbook, the wallet. `onProgress`
 * hears each step in words. Throws the reason when it fails (UserRejected when the wallet declines).
 */
export async function placeOrder(
	t: Ticket,
	ctx: { address: string; route: Route; pricing?: Pricing; mark?: BigNumber; onProgress: (text: string) => void },
): Promise<Placed> {
	const onBook = async (noQuotes: boolean): Promise<Placed> => {
		const msg = await bookMsg(t, ctx.address, ctx.mark)
		ctx.onProgress('Confirm in your wallet…')
		const { txHash } = await broadcast(msg)
		return { kind: 'placed', txHash, noQuotes }
	}
	if (ctx.route === 'book') return onBook(false)

	const mark = ctx.pricing?.mark ?? (ctx.mark && toDec(ctx.mark))
	if (!mark) throw new Error('No price right now. Try again in a moment.')
	const indicative = tierPrice(ctx.pricing, t.quantity.toNumber() * num(mark), t.direction) ?? mark
	const order = rfqOrder(t, indicative, mark)
	if ('error' in order) throw new Error(`${order.error}.`)
	const limit = t.type === 'limit'
	const result = await trade(order, (p) => ctx.onProgress(progressText(p)), limit ? { limit: { price: order.worstPrice } } : null)
	if (result.kind === 'filled') return { kind: 'filled', fill: result.fill, requested: result.requested, txHash: result.txHash, rested: limit && result.fill.quantity < decOf(result.requested) }
	if (!limit) return { kind: 'no-quotes' }
	ctx.onProgress('No maker filled it now; placing it on the orderbook…')
	return onBook(true)
}

/** "0.5 BTC", for messages. */
export const sizeText = (t: Pick<Ticket, 'quantity' | 'market'>) => `${plain(t.quantity)} ${t.market.baseSymbol}`
