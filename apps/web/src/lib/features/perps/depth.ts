// The order book as the perps page draws it: levels grouped by a multiple of the price tick, running totals for the depth
// bars, the spread, and how the depth shown divides between buyers and sellers. Numbers here are for display; a level's
// price stays exact (BigNumber), since clicking it puts it in the order form.
import type { Level } from '$lib/features/trade/book'
import { BigNumber, big } from '$lib/features/trade/math'

/** Groupings the book offers, as multiples of the market's price tick. */
export const STEPS = [1, 2, 5, 10, 50, 100]

/**
 * The grouping a market starts with: the largest one no wider than a basis point of the price, so a book on BTC (tick 1 at
 * 50,000) groups by 5 and one on a market whose tick is already coarse isn't grouped at all.
 */
export function defaultStep(tick: BigNumber, price: number | undefined): number {
	if (!price || !tick.gt(0)) return 1
	const most = price / 10_000
	return STEPS.filter((s) => tick.toNumber() * s <= most).at(-1) ?? 1
}

// Half the price, or one and a half times it.
const FAR = 0.5

/**
 * The levels anywhere near the price. A bid of 510 BTC at a dollar costs its owner $510: shown, it would dwarf every bar
 * and turn the shares upside down. All of them when none is near, or the price isn't known.
 */
export function nearPrice(levels: Level[], price: number | undefined): Level[] {
	if (!price) return levels
	const near = levels.filter((l) => Math.abs(l.p / price - 1) <= FAR)
	return near.length ? near : levels
}

/** One row of the book: its price, its size in base, and the running total from the best price. */
export type Row = { price: BigNumber; size: number; total: number }

/**
 * Levels merged into groups of `step` (a price, a multiple of the tick), best first: bids round down to their group and
 * asks up, so a group never shows a better price than its orders. At most `max` rows.
 */
export function groupLevels(levels: Level[], step: BigNumber, side: 'bid' | 'ask', max = Infinity): Row[] {
	const rows: Row[] = []
	const s = step.toNumber()
	let index: number | undefined
	let total = 0
	for (const l of levels) {
		// The small nudge keeps 0.3 / 0.1 (2.9999…) in group 3.
		const i = side === 'bid' ? Math.floor(l.p / s + 1e-9) : Math.ceil(l.p / s - 1e-9)
		total += l.q
		if (i === index) {
			const last = rows[rows.length - 1]!
			last.size += l.q
			last.total = total
			continue
		}
		if (rows.length >= max) break
		index = i
		rows.push({ price: step.times(i), size: l.q, total })
	}
	return rows
}

/** The spread between the best bid and ask: in price and as a share of the middle. */
export function spreadOf(bid: BigNumber | undefined, ask: BigNumber | undefined): { abs: BigNumber; pct: number } | undefined {
	if (!bid || !ask) return undefined
	const abs = ask.minus(bid)
	const mid = ask.plus(bid).div(2)
	return { abs, pct: mid.gt(0) ? abs.div(mid).toNumber() : 0 }
}

/** The buyers' share of the size in the rows shown (the sellers' is the rest); undefined when both sides are empty. */
export function bidShare(bids: Row[], asks: Row[]): number | undefined {
	const b = bids.at(-1)?.total ?? 0
	const a = asks.at(-1)?.total ?? 0
	return b + a > 0 ? b / (b + a) : undefined
}

/** The size within `within` (a fraction) of the mark on one side of the book: what a closing market order may find. */
export function depthNear(levels: Level[], mark: BigNumber, within: number, side: 'bid' | 'ask'): BigNumber {
	const edge = mark.times(side === 'bid' ? 1 - within : 1 + within)
	let size = big(0)
	for (const l of levels) {
		if (side === 'bid' ? l.price.lt(edge) : l.price.gt(edge)) break
		size = size.plus(l.quantity)
	}
	return size
}
