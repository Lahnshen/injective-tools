// The Limit tab's order: what a limit order on the pair's Helix spot market does with the amount and price the user
// typed, and why it can't be placed yet. The side is implied by the tokens: selling the base, or buying it with the quote.
// Pure (no requests), so the form recomputes it on every keystroke. Loaded with the Limit tab (the trade modules bring
// sdk-ts). Tested in limit.test.ts.
import type { Market } from '$lib/features/trade/markets'
import { BigNumber, big, plain, toTick } from '$lib/features/trade/math'
import { normalizeDenom } from './forms'
import { baseUnits, human } from './units'

export type LimitInput = {
	market: Market
	/** The token the user sells (the market's base or quote). */
	fromDenom: string
	/** Base units of `fromDenom`. */
	amountIn: bigint
	/** Human quote per base; undefined while the field is empty. */
	price?: BigNumber
	bestBid?: BigNumber
	bestAsk?: BigNumber
	/** What the wallet may spend of `fromDenom` (spendable()), when known. */
	available?: bigint
	/** The taker fee rate the trader pays in the end (effectiveTakerFee). */
	takerFee: BigNumber
}

export type LimitPlan = {
	isBuy: boolean
	/** Human base quantity, on the quantity tick. */
	quantity: BigNumber
	/** Base units of the other token, if the whole order fills at the price. */
	receive: bigint
	/** Base units of `fromDenom` the chain holds while the order is open. */
	locks: bigint
	/** The price reaches the other side of the book: the order fills now, as a taker, up to the price. */
	crosses: boolean
	/** Why it can't be placed: a short label for the button and a sentence for under it. */
	problem?: { label: string; detail?: string }
}

const onTick = (value: BigNumber, tick: BigNumber) => !tick.gt(0) || value.mod(tick).isZero()

export function planLimit(o: LimitInput): LimitPlan {
	const m = o.market
	const isBuy = normalizeDenom(o.fromDenom) !== normalizeDenom(m.baseDenom ?? '')
	const price = o.price?.gt(0) ? o.price : undefined
	const crosses = !!price && (isBuy ? !!o.bestAsk && price.gte(o.bestAsk) : !!o.bestBid && price.lte(o.bestBid))

	let quantity = big(0)
	let receive = 0n
	let locks = o.amountIn
	if (price) {
		if (isBuy) {
			// The chain holds quantity × price × (1 + taker fee) of the quote while a buy is open (it may fill as a taker).
			quantity = toTick(human(o.amountIn, m.quoteDecimals).div(price.times(m.takerFeeRate.plus(1))), m.quantityTick)
			receive = baseUnits(quantity, m.baseDecimals)
			locks = baseUnits(quantity.times(price).times(m.takerFeeRate.plus(1)), m.quoteDecimals, 'up')
		} else {
			quantity = human(o.amountIn, m.baseDecimals)
			// Resting, it earns the maker rate (negative on many markets: a rebate); crossing, it pays the taker fee.
			const fee = crosses ? o.takerFee : m.makerFeeRate
			receive = baseUnits(quantity.times(price).times(big(1).minus(fee)), m.quoteDecimals)
		}
	}

	const plan: LimitPlan = { isBuy, quantity, receive, locks, crosses }
	const base = m.baseSymbol
	const quote = m.quoteSymbol
	if (o.amountIn <= 0n) plan.problem = { label: 'Enter an amount' }
	else if (!price) plan.problem = { label: 'Enter a price' }
	else if (!onTick(price, m.priceTick)) plan.problem = { label: 'Check the price', detail: `Prices on ${m.ticker} move in steps of ${plain(m.priceTick)} ${quote}.` }
	else if (!isBuy && !onTick(quantity, m.quantityTick)) plan.problem = { label: 'Check the amount', detail: `Amounts on ${m.ticker} move in steps of ${plain(m.quantityTick)} ${base}.` }
	else if (!quantity.gt(0)) plan.problem = { label: 'Amount too small', detail: `This buys less than ${plain(m.quantityTick)} ${base}, the smallest amount on ${m.ticker}.` }
	else if (quantity.times(price).lt(m.minNotional)) plan.problem = { label: 'Below the minimum', detail: `An order on ${m.ticker} must be worth at least ${plain(m.minNotional)} ${quote}.` }
	else if (o.available !== undefined && plan.locks > o.available) {
		const symbol = isBuy ? quote : base
		plan.problem = { label: `Not enough ${symbol}`, detail: isBuy ? `The order holds ${plain(human(plan.locks, m.quoteDecimals))} ${quote}: the price, the amount and the taker fee.` : undefined }
	}
	return plan
}
