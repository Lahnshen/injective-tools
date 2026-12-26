// Exact decimal math for the exchange module: prices, quantities and margins are BigNumber (arbitrary precision), never
// JS floats, from what the user types to the chain-format strings the order messages carry. Plain numbers appear only
// for display (fmtPrice / fmtAmount) and chart data.
import {
	derivativeMarginToChainMarginToFixed,
	derivativePriceToChainPriceToFixed,
	derivativeQuantityToChainQuantityToFixed,
	spotPriceToChainPriceToFixed,
	spotQuantityToChainQuantityToFixed,
} from '@injectivelabs/sdk-ts'
import { BigNumber } from '@injectivelabs/utils'
import type { Market } from './markets'

export { BigNumber }
export const ZERO = new BigNumber(0)
export const big = (value: BigNumber.Value) => new BigNumber(value)

/** What the user typed ('1.5', '.5', '1,000') as a BigNumber; undefined when empty or not a plain decimal. */
export function parseDecimal(text: string): BigNumber | undefined {
	const value = text.trim().replace(/,/g, '')
	if (!/^\d*\.?\d*$/.test(value) || value === '' || value === '.') return undefined
	return new BigNumber(value)
}

/** The value rounded to a multiple of `tick`: down (the default) or up. */
export function toTick(value: BigNumber, tick: BigNumber, mode: 'down' | 'up' = 'down'): BigNumber {
	if (!tick.gt(0)) return value
	return value.div(tick).integerValue(mode === 'down' ? BigNumber.ROUND_FLOOR : BigNumber.ROUND_CEIL).times(tick)
}

/** How many decimals a tick allows: 0.001 → 3, 0.5 → 1, 100 → 0. */
export const tickDecimals = (tick: BigNumber) => tick.decimalPlaces() ?? 0

/** A decimal string for an input field: no exponent, no trailing zeros. */
export const plain = (value: BigNumber) => value.toFixed()

// --- Indexer (chain format) → human ------------------------------------------------------------------------------
// The indexer answers in chain format: spot prices are quote base units per base base unit, spot quantities are base
// units; derivative prices and margins are quote base units, derivative quantities are already human.

export const humanPrice = (m: Market, chain: BigNumber.Value) =>
	m.kind === 'spot' ? big(chain).shiftedBy(m.baseDecimals - m.quoteDecimals) : big(chain).shiftedBy(-m.quoteDecimals)

export const humanQuantity = (m: Market, chain: BigNumber.Value) => (m.kind === 'spot' ? big(chain).shiftedBy(-m.baseDecimals) : big(chain))

/** A quote amount (margin, fee, PnL) in quote base units → human. */
export const humanQuote = (m: Market, chain: BigNumber.Value) => big(chain).shiftedBy(-m.quoteDecimals)

// --- Human → chain format, for the exchange module's order messages -----------------------------------------------
// The sdk-ts v1beta1 Msg classes take these chain-format values and add the 18-decimal Dec scaling themselves.

export const chainPrice = (m: Market, price: BigNumber) =>
	m.kind === 'spot'
		? spotPriceToChainPriceToFixed({ value: price.toFixed(), baseDecimals: m.baseDecimals, quoteDecimals: m.quoteDecimals })
		: derivativePriceToChainPriceToFixed({ value: price.toFixed(), quoteDecimals: m.quoteDecimals })

export const chainQuantity = (m: Market, quantity: BigNumber) =>
	m.kind === 'spot'
		? spotQuantityToChainQuantityToFixed({ value: quantity.toFixed(), baseDecimals: m.baseDecimals })
		: derivativeQuantityToChainQuantityToFixed({ value: quantity.toFixed() })

/** A margin in quote, rounded up to the quote token's smallest unit so it never falls under what the chain asks. */
export const chainMargin = (m: Market, margin: BigNumber) =>
	derivativeMarginToChainMarginToFixed({ value: margin.decimalPlaces(m.quoteDecimals, BigNumber.ROUND_CEIL).toFixed(), quoteDecimals: m.quoteDecimals })

/** A quote amount (human) in the quote token's base units, as a bigint (rounded down). */
export const quoteBase = (m: Market, amount: BigNumber) => BigInt(amount.shiftedBy(m.quoteDecimals).integerValue(BigNumber.ROUND_FLOOR).toFixed())

// --- Perpetuals ------------------------------------------------------------------------------------------------------

// The mark price moves between our read and the block that runs the order (simulations on mainnet saw 0.1% within
// seconds): the mark-price check below assumes it moved this much against the order.
const MARK_MOVE = big('0.01')

/**
 * The margin a perp order posts: notional / leverage, but never less than the chain asks. The exchange module checks
 * margin ≥ initialMarginRatio × price × quantity, and against the mark price: for a buy
 * margin ≥ quantity × (price − mark × (1 − IMR)), for a sell margin ≥ quantity × (mark × (1 + IMR) − price).
 * The second check matters at high leverage for market orders, whose price is the worst price (best level ± slippage).
 */
export function orderMargin(o: { isBuy: boolean; price: BigNumber; quantity: BigNumber; leverage: number; initialMarginRatio: BigNumber; markPrice?: BigNumber }): BigNumber {
	const notional = o.price.times(o.quantity)
	let margin = BigNumber.max(notional.div(o.leverage), notional.times(o.initialMarginRatio))
	if (o.markPrice?.gt(0)) {
		const imr = o.initialMarginRatio
		const mark = o.markPrice.times(o.isBuy ? big(1).minus(MARK_MOVE) : MARK_MOVE.plus(1))
		const byMark = o.isBuy ? o.quantity.times(o.price.minus(mark.times(big(1).minus(imr)))) : o.quantity.times(mark.times(imr.plus(1)).minus(o.price))
		margin = BigNumber.max(margin, byMark)
	}
	return margin
}

/**
 * Where a position gets liquidated (approximately: funding and fees move it): where its margin plus PnL falls to the
 * maintenance margin. Long: (entry × q − margin) / (q × (1 − MMR)); short: (entry × q + margin) / (q × (1 + MMR)).
 */
export function liquidationPrice(o: { isLong: boolean; entry: BigNumber; quantity: BigNumber; margin: BigNumber; maintenanceMarginRatio: BigNumber }): BigNumber | undefined {
	if (!o.quantity.gt(0)) return undefined
	const notional = o.entry.times(o.quantity)
	const mmr = o.maintenanceMarginRatio
	const price = o.isLong ? notional.minus(o.margin).div(o.quantity.times(big(1).minus(mmr))) : notional.plus(o.margin).div(o.quantity.times(mmr.plus(1)))
	return BigNumber.max(price, ZERO)
}

/**
 * Where the position an order leaves would be liquidated: merged with the one already open on its side, or what's left of
 * the order once it has closed the one on the other side. Undefined for an order that only shrinks a position.
 */
export function liquidationAfter(
	order: { isLong: boolean; price: BigNumber; quantity: BigNumber; margin: BigNumber },
	position: { isLong: boolean; entry: BigNumber; quantity: BigNumber; margin: BigNumber } | undefined,
	maintenanceMarginRatio: BigNumber,
): BigNumber | undefined {
	const { isLong, price, quantity, margin } = order
	if (!position) return liquidationPrice({ isLong, entry: price, quantity, margin, maintenanceMarginRatio })
	if (position.isLong === isLong) {
		const total = quantity.plus(position.quantity)
		const entry = price.times(quantity).plus(position.entry.times(position.quantity)).div(total)
		return liquidationPrice({ isLong, entry, quantity: total, margin: margin.plus(position.margin), maintenanceMarginRatio })
	}
	const rest = quantity.minus(position.quantity)
	if (!rest.gt(0)) return undefined
	return liquidationPrice({ isLong, entry: price, quantity: rest, margin: margin.times(rest).div(quantity), maintenanceMarginRatio })
}

/** Unrealized PnL of a position in quote: (mark − entry) × q for a long, the opposite for a short. */
export const unrealizedPnl = (isLong: boolean, entry: BigNumber, mark: BigNumber, quantity: BigNumber) => mark.minus(entry).times(quantity).times(isLong ? 1 : -1)
