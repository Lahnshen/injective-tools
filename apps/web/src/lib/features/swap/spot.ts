// Venue: a market order on one Helix spot market (exchange module v2, MsgCreateSpotMarketOrder), for any pair with an
// active spot market, priced from the chain's order book. The atomic swap contract (helix.ts) knows only its configured
// routes; this covers every market. Bank denoms only. The order is IOC: it fills what the book has within the worst price,
// and any unfilled part stays in the wallet. Also the market and fee helpers the Limit tab shares.
// Loaded with import() (quotes.ts, the Limit tab): the trade modules bring sdk-ts.
import { fetchBook, type Level } from '$lib/features/trade/book'
import { fetchMarkets, type Market } from '$lib/features/trade/markets'
import { BigNumber, big, tickDecimals, toTick, ZERO } from '$lib/features/trade/math'
import { orderMsg, worstPrice } from '$lib/features/trade/orders'
import { lcd } from '$lib/injective/rpc'
import { broadcast } from '$lib/injective/tx'
import { normalizeDenom } from './forms'
import { baseUnits, human } from './units'
import type { Quote, SwapRequest } from './types'

// --- Markets -------------------------------------------------------------------------------------------------------

/** The active spot market whose base and quote are the two denoms, either way round (undefined when there is none). */
export async function spotMarketFor(a: string, b: string): Promise<Market | undefined> {
	if (a.startsWith('cw20:') || b.startsWith('cw20:')) return undefined
	const [x, y] = [normalizeDenom(a), normalizeDenom(b)]
	const markets = await fetchMarkets(['spot'])
	return markets.find((m) => {
		if (!m.baseDenom) return false
		const [base, quote] = [normalizeDenom(m.baseDenom), normalizeDenom(m.quoteDenom)]
		return (base === x && quote === y) || (base === y && quote === x)
	})
}

/** For each denom (normalized), the denoms it has an active spot market with, either way round. */
export async function spotPairs(): Promise<Map<string, Set<string>>> {
	const pairs = new Map<string, Set<string>>()
	const add = (a: string, b: string) => {
		const set = pairs.get(a) ?? new Set<string>()
		pairs.set(a, set.add(b))
	}
	for (const m of await fetchMarkets(['spot'])) {
		if (!m.baseDenom) continue
		const [base, quote] = [normalizeDenom(m.baseDenom), normalizeDenom(m.quoteDenom)]
		add(base, quote)
		add(quote, base)
	}
	return pairs
}

// --- Fees ------------------------------------------------------------------------------------------------------------

type ExchangeParams = { params: { relayer_fee_share_rate: string; minimal_protocol_fee_rate?: string } }

// The exchange module's fee split changes by governance only: read once per session (a failed read is retried). The
// Limit tab asks for it together with the markets, so the two requests don't wait on each other.
let params: Promise<{ share: BigNumber; minimal: BigNumber }> | undefined
export function feeParams() {
	if (!params) {
		// The v2 path is spelled exchangeParams (exchange_params answers "Not Implemented").
		params = lcd<ExchangeParams>('/injective/exchange/v2/exchangeParams').then(({ params: p }) => ({
			share: big(p.relayer_fee_share_rate),
			minimal: big(p.minimal_protocol_fee_rate ?? 0),
		}))
		params.catch(() => (params = undefined))
	}
	return params
}

/**
 * The taker fee rate the trader pays in the end. orderMsg makes the trader's own address the fee recipient, so the
 * relayer's share of the fee comes back: takerFee × (1 − relayer share). The protocol keeps at least its minimal rate
 * (when the market's taker rate is above it), which matters only on the markets whose taker fee is that minimum.
 */
export async function effectiveTakerFee(m: Market): Promise<BigNumber> {
	const { share, minimal } = await feeParams()
	return BigNumber.max(m.takerFeeRate.times(big(1).minus(share)), BigNumber.min(m.takerFeeRate, minimal))
}

// --- Units -----------------------------------------------------------------------------------------------------------

/** A price on the market's tick for display: "4.658". */
const priceText = (m: Market, price: BigNumber) => price.toFormat(tickDecimals(m.priceTick))

// --- Walking the book ------------------------------------------------------------------------------------------------

/** What `quantity` takes from the levels (best first): how much of it they hold, its cost and the last price touched. */
function walk(levels: Level[], quantity: BigNumber): { filled: BigNumber; cost: BigNumber; last?: BigNumber } {
	let left = quantity
	let cost = ZERO
	let last: BigNumber | undefined
	for (const l of levels) {
		if (!left.gt(0)) break
		const take = BigNumber.min(left, l.quantity)
		cost = cost.plus(take.times(l.price))
		left = left.minus(take)
		last = l.price
	}
	return { filled: quantity.minus(left), cost, last }
}

/** How much base `budget` (quote) buys from the asks at their prices, without fees. */
function affordable(asks: Level[], budget: BigNumber): BigNumber {
	let left = budget
	let quantity = ZERO
	for (const l of asks) {
		if (!left.gt(0)) break
		const take = BigNumber.min(l.quantity, left.div(l.price))
		quantity = quantity.plus(take)
		left = left.minus(take.times(l.price))
	}
	return quantity
}

/**
 * The largest buy quantity (on the tick) whose order the chain accepts with `budget` quote: the chain holds
 * q × worst(q) × (1 + taker fee) when the order is placed, where worst(q) is the highest ask q reaches, moved by the
 * slippage. That hold grows with q, so the quantities that fit are a range from 0: a binary search over ticks finds
 * its end. Only quantities the fetched levels fill completely count (the book beyond them is unknown).
 */
function buyQuantity(m: Market, asks: Level[], budget: BigNumber, slippageBps: number): BigNumber {
	const fits = (q: BigNumber) => {
		const w = walk(asks, q)
		if (w.filled.lt(q) || !w.last) return false
		return q.times(worstPrice(m, true, w.last, slippageBps)).times(m.takerFeeRate.plus(1)).lte(budget)
	}
	// No quantity can cost less than the book's prices plus the fee: an upper bound to search under.
	const top = toTick(affordable(asks, budget.div(m.takerFeeRate.plus(1))), m.quantityTick)
	let lo = ZERO
	let hi = top.div(m.quantityTick).integerValue(BigNumber.ROUND_FLOOR)
	while (lo.lt(hi)) {
		const mid = lo.plus(hi).plus(1).div(2).integerValue(BigNumber.ROUND_FLOOR)
		if (fits(mid.times(m.quantityTick))) lo = mid
		else hi = mid.minus(1)
	}
	return lo.times(m.quantityTick)
}

// --- Venue -----------------------------------------------------------------------------------------------------------

/** A market order on the pair's Helix spot market, or null when there is none or the size can't be placed. */
export async function quoteSpot(req: SwapRequest): Promise<Quote | null> {
	const { from, to, amountIn, slippageBps, account } = req
	// The fee split is asked meanwhile (read below; a pair without a market doesn't need it).
	const [m] = await Promise.all([spotMarketFor(from.denom, to.denom), feeParams().catch(() => undefined)])
	if (!m || !m.baseDenom) return null
	const sell = normalizeDenom(m.baseDenom) === normalizeDenom(from.denom)
	const base = sell ? from : to
	const quote = sell ? to : from
	// The market converts with its own decimals: a token list that disagrees would make every amount wrong.
	if (base.decimals !== m.baseDecimals || quote.decimals !== m.quoteDecimals) return null

	const [book, fee] = await Promise.all([fetchBook(m), effectiveTakerFee(m)])
	let quantity: BigNumber
	let fill: ReturnType<typeof walk>
	if (sell) {
		quantity = toTick(human(amountIn, m.baseDecimals), m.quantityTick)
		fill = walk(book.bids, quantity)
		// Deeper than the fetched levels: sell what they hold, and the rest stays in the wallet.
		if (fill.filled.lt(quantity)) {
			quantity = toTick(fill.filled, m.quantityTick)
			fill = walk(book.bids, quantity)
		}
	} else {
		quantity = buyQuantity(m, book.asks, human(amountIn, m.quoteDecimals), slippageBps)
		fill = walk(book.asks, quantity)
	}
	if (!quantity.gt(0) || !fill.last) return null
	const worst = worstPrice(m, !sell, fill.last, slippageBps)
	// The chain refuses an order worth less than the market's minimum (checked on the worst price).
	if (quantity.times(worst).lt(m.minNotional)) return null

	const feeAmount = fill.cost.times(fee)
	const amounts = sell
		? {
				amountIn: baseUnits(quantity, m.baseDecimals),
				amountOut: baseUnits(fill.cost.minus(feeAmount), m.quoteDecimals),
				minOut: baseUnits(quantity.times(worst).times(big(1).minus(fee)), m.quoteDecimals),
			}
		: {
				// The estimated spend: what the fills cost plus the fee. The chain holds more while the order runs (worst
				// price, full taker fee) and returns the rest; what the order can't use stays in the wallet.
				amountIn: baseUnits(fill.cost.plus(feeAmount), m.quoteDecimals, 'up'),
				amountOut: baseUnits(quantity, m.baseDecimals),
				minOut: baseUnits(quantity, m.baseDecimals),
			}
	if (amounts.amountOut <= 0n) return null

	return {
		venue: 'spot',
		name: 'Helix spot market',
		request: req,
		...amounts,
		slippage: true,
		needsEvm: false,
		signable: !!account,
		fee: { amount: baseUnits(feeAmount, m.quoteDecimals, 'up'), denom: m.quoteDenom },
		worstPrice: `1 ${base.symbol} = ${priceText(m, worst)} ${quote.symbol}`,
		at: Date.now(),
		execute: () => {
			if (!account) return Promise.reject(new Error('Connect a wallet first.'))
			return broadcast(orderMsg(m, { address: account.injective, isBuy: !sell, type: 'market', price: worst, quantity }))
		},
	}
}
