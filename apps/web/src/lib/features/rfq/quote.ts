// The RFQ order and the contract's accept_quote message, per docs/research/truecurrent.md §2 (shape verified against
// mainnet txs). Pure functions (no app imports), so a plain script can check the builder against the doc's example.
//
// Rules from the contract and the makers' signatures:
// - margin and quantity are sent in the request and again in accept_quote as the exact same canonical strings: the makers
//   sign them. worst_price is not signed.
// - a quote's own fields go through unchanged; its signature arrives as 0x-hex and the contract wants base64; expiry is
//   the enum {"ts": ms} or {"h": height}, never a bare number.
// - quotes are consumed in array order: ascending price for a long, descending for a short; at most 25.
// - (taker, rfq_id) is a one-time nonce: each accept uses the rfq_id the indexer gave that request.
import type { RFQQuoteType } from '@injectivelabs/sdk-ts'
import { EXPIRY_MARGIN_MS, MARK_BAND, MAX_QUOTES, RFQ_CONTRACT } from './config'
import { ceilTo, dec, decOf, div, floorTo, max, min, mul, str, tickOf, ZERO, type Dec } from './decimal'

export type Direction = 'long' | 'short'

/** What the taker asks for, every number already a canonical string. */
export type RfqOrder = {
	marketId: string
	direction: Direction
	/** Base units of the perp (human), tick-quantized. */
	quantity: string
	/** USDC the taker puts up; "0" closes or reduces. */
	margin: string
	/** Max price for a long, min price for a short, on the price tick. */
	worstPrice: string
}

type MarketTicks = { id: string; priceTick: Dec; quantityTick: Dec; minNotional: Dec; initialMarginRatio: Dec }

const MARGIN_TICK = tickOf(6)
const BPS = 10_000n

/**
 * The worst acceptable price: the indicative price moved by the slippage against the taker, on the price tick (up for a
 * long, down for a short), kept within the indexer's ±20% band around the mark price.
 */
export function worstPrice(market: MarketTicks, direction: Direction, indicative: Dec, mark: Dec, slippageBps: number): Dec {
	const bps = BigInt(Math.round(slippageBps))
	const band = decOf(MARK_BAND)
	if (direction === 'long') {
		const worst = ceilTo((indicative * (BPS + bps)) / BPS, market.priceTick)
		return min(worst, floorTo(mark + mul(mark, band), market.priceTick))
	}
	const worst = floorTo((indicative * (BPS - bps)) / BPS, market.priceTick)
	return max(worst, ceilTo(mark - mul(mark, band), market.priceTick))
}

export type OrderInput = {
	market: MarketTicks
	direction: Direction
	/** Base quantity (human); rounded down to the quantity tick. */
	quantity: Dec
	leverage: number
	/** The tier's ask for a long, bid for a short. */
	indicative: Dec
	mark: Dec
	slippageBps: number
	/** A limit order's price, on the price tick: it is the worst price as is, and values the order. */
	limit?: Dec
}

/**
 * The exchange's initial margin for opening `quantity` at `price` (what TrueCurrent's app caps leverage with): IMR of
 * the notional at that price, and at least IMR of the notional at the mark plus what a long pays above the mark (a short
 * sells below it). A quote whose fill would leave the margin under this is refused on chain.
 */
function initialMargin(market: MarketTicks, direction: Direction, quantity: Dec, price: Dec, mark: Dec): Dec {
	const imr = market.initialMarginRatio
	const againstMark = direction === 'long' ? price - mark : mark - price
	return max(mul(mul(quantity, price), imr), mul(mul(quantity, mark), imr) + mul(quantity, againstMark))
}

/**
 * Opening order: the quantity rounded down to its tick; margin = notional ÷ leverage rounded down to 6 decimals (the
 * notional at the indicative price, or at the limit), but never less than the initial margin at the worst price (rounded
 * up). The worst price is the indicative price ± slippage, or the limit. Returns a reason instead when the order can't be
 * made.
 */
export function openOrder(input: OrderInput): RfqOrder | { error: string } {
	const { market, direction, leverage, indicative, mark, slippageBps, limit } = input
	if (input.quantity <= ZERO) return { error: 'Enter an amount' }
	const price = limit ?? indicative
	if (price <= ZERO) return { error: 'No price right now' }
	const quantity = floorTo(input.quantity, market.quantityTick)
	if (quantity <= ZERO || mul(quantity, price) < market.minNotional) return { error: `Minimum is ${str(market.minNotional)} USDC` }
	const worst = limit ?? worstPrice(market, direction, indicative, mark, slippageBps)
	// At (or near) the market's maximum leverage, a fill above the mark (below it for a short) needs more than
	// notional ÷ leverage, or every quote fails on chain: the margin goes up to what the exchange asks (as for orderbook orders).
	const margin = max(floorTo(div(mul(quantity, price), decOf(leverage)), MARGIN_TICK), ceilTo(initialMargin(market, direction, quantity, worst, mark), MARGIN_TICK))
	if (margin <= ZERO) return { error: 'Enter an amount' }
	return {
		marketId: market.id,
		direction,
		quantity: str(quantity),
		margin: str(margin),
		worstPrice: str(worst),
	}
}

/**
 * Closing (or reducing) order for a position: the opposite direction, the quantity on its tick, margin "0". The worst
 * price is the indicative price ± slippage, or a limit price.
 */
export function closeOrder(market: MarketTicks, isLong: boolean, quantity: Dec, indicative: Dec, mark: Dec, slippageBps: number, limit?: Dec): RfqOrder {
	const direction: Direction = isLong ? 'short' : 'long'
	return {
		marketId: market.id,
		direction,
		quantity: str(floorTo(quantity, market.quantityTick)),
		margin: '0',
		worstPrice: str(limit ?? worstPrice(market, direction, indicative, mark, slippageBps)),
	}
}

/**
 * The quotes worth sending: for this rfq_id, market, direction and taker; not about to expire; within the worst price;
 * the best one per maker; sorted best first (ascending for a long, descending for a short) and capped at 25.
 */
export function usableQuotes(quotes: RFQQuoteType[], ctx: { rfqId: number; order: RfqOrder; taker: string; now: number }): RFQQuoteType[] {
	const { rfqId, order, taker, now } = ctx
	const long = order.direction === 'long'
	const worst = decOf(order.worstPrice)
	const best = new Map<string, { quote: RFQQuoteType; price: Dec }>()
	for (const q of quotes) {
		const price = dec(q.price)
		if (price === undefined || price <= ZERO || !q.signature || !q.maker) continue
		if (q.rfqId !== rfqId || q.marketId.toLowerCase() !== order.marketId.toLowerCase() || q.takerDirection !== order.direction) continue
		if ((q.taker && q.taker !== taker) || (q.contractAddress && q.contractAddress !== RFQ_CONTRACT)) continue
		if (q.expiry.timestamp !== undefined ? q.expiry.timestamp - now < EXPIRY_MARGIN_MS : q.expiry.height === undefined) continue
		if (long ? price > worst : price < worst) continue
		const seen = best.get(q.maker)
		if (!seen || (long ? price < seen.price : price > seen.price)) best.set(q.maker, { quote: q, price })
	}
	return [...best.values()]
		.sort((a, b) => (a.price === b.price ? 0 : (a.price < b.price) === long ? -1 : 1))
		.slice(0, MAX_QUOTES)
		.map((x) => x.quote)
}

/**
 * What the contract does with the part no quote filled: nothing (null), rest it on the orderbook as a limit order at
 * this price (placed through the taker's MsgBatchUpdateOrders grant), or send it to the orderbook as a market order.
 */
export type UnfilledAction = null | { limit: { price: string } } | { market: Record<string, never> }

/** The accept_quote execute message, in the field order of the verified mainnet txs. */
export function acceptQuoteMsg(order: RfqOrder, rfqId: number, quotes: RFQQuoteType[], cid?: string, unfilledAction: UnfilledAction = null) {
	return {
		accept_quote: {
			rfq_id: rfqId,
			market_id: order.marketId,
			direction: order.direction,
			margin: order.margin,
			quantity: order.quantity,
			worst_price: order.worstPrice,
			quotes: quotes.map(quoteForContract),
			unfilled_action: unfilledAction,
			...(cid ? { cid } : {}),
		},
	}
}

function quoteForContract(q: RFQQuoteType) {
	return {
		maker: q.maker,
		margin: q.margin,
		quantity: q.quantity,
		price: q.price,
		expiry: q.expiry.timestamp !== undefined ? { ts: q.expiry.timestamp } : { h: q.expiry.height },
		signature: hexToBase64(q.signature),
		sign_mode: q.signMode,
		...(q.signMode === 'v2' ? { evm_chain_id: q.evmChainId } : {}),
		maker_subaccount_nonce: q.makerSubaccountNonce,
		...(q.minFillQuantity ? { min_fill_quantity: q.minFillQuantity } : {}),
	}
}

function hexToBase64(hex: string): string {
	const clean = hex.replace(/^0x/i, '')
	let binary = ''
	for (let i = 0; i < clean.length; i += 2) binary += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16))
	return btoa(binary)
}

/** What a settlement filled: the wasm-rfq-accept-quote event's results, priced with the quotes that were sent. */
export type Fill = {
	quantity: Dec
	/** Volume-weighted average price; undefined when nothing filled. */
	avgPrice?: Dec
	makers: { maker: string; quantity: Dec; price: Dec }[]
}

export function fillFromResults(results: { maker: string; q: string }[], quotes: RFQQuoteType[]): Fill {
	const makers: Fill['makers'] = []
	let quantity = ZERO
	let value = ZERO
	for (const r of results) {
		const q = dec(r.q)
		const price = dec(quotes.find((x) => x.maker === r.maker)?.price ?? '')
		if (q === undefined || q <= ZERO || price === undefined) continue
		makers.push({ maker: r.maker, quantity: q, price })
		quantity += q
		value += mul(q, price)
	}
	return { quantity, avgPrice: quantity > ZERO ? div(value, quantity) : undefined, makers }
}
