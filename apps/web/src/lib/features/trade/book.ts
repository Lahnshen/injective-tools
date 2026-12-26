// A market's orderbook from the chain, in human units, and the average price a market order would fill at.
import { chainExchangeV2 } from '$lib/injective/clients'
import { BigNumber, big } from './math'
import type { Market } from './markets'

/** One price level. `price`/`quantity` are exact; `p`/`q` are the same as numbers for display and depth bars. */
export type Level = { price: BigNumber; quantity: BigNumber; p: number; q: number }

/** Bids best (highest) first, asks best (lowest) first. */
export type Book = { marketId: string; bids: Level[]; asks: Level[] }

// Levels fetched per side: enough to estimate a market order's average price.
const LEVELS = 50

const level = (price: BigNumber, quantity: BigNumber): Level => ({ price, quantity, p: price.toNumber(), q: quantity.toNumber() })

/**
 * The book from the exchange module's v2 query, limited to the best levels per side (the indexer's full book can hold
 * thousands of levels: INJ/USDT spot has over 12,000 asks, too much to poll every few seconds). The v2 query answers in
 * human units, as 18-decimal Dec integers.
 */
export async function fetchBook(m: Market): Promise<Book> {
	const params = { marketId: m.id, limit: LEVELS }
	const raw = m.kind === 'spot' ? await chainExchangeV2.fetchSpotOrderbook(params) : await chainExchangeV2.fetchDerivativeOrderbook(params)
	const human = (l: { price: string; quantity: string }) => level(big(l.price).shiftedBy(-18), big(l.quantity).shiftedBy(-18))
	const bids = raw.buys.map(human).sort((a, b) => b.price.comparedTo(a.price) ?? 0)
	const asks = raw.sells.map(human).sort((a, b) => a.price.comparedTo(b.price) ?? 0)
	return { marketId: m.id, bids, asks }
}

/**
 * The average price a market order of `quantity` would fill at, walking the book's levels on the opposite side; and
 * whether the book is deep enough for all of it. undefined when that side is empty.
 */
export function estimateFill(levels: Level[], quantity: BigNumber): { average: BigNumber; filled: boolean } | undefined {
	if (!levels.length) return undefined
	if (!quantity.gt(0)) return { average: levels[0].price, filled: true }
	let left = quantity
	let cost = new BigNumber(0)
	for (const l of levels) {
		const take = BigNumber.min(left, l.quantity)
		cost = cost.plus(take.times(l.price))
		left = left.minus(take)
		if (!left.gt(0)) break
	}
	const filled = quantity.minus(left)
	return { average: filled.gt(0) ? cost.div(filled) : levels[0].price, filled: !left.gt(0) }
}
