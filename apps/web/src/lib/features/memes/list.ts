// What the meme coin pages decide from the API's answers: which coins lead, what traded today, what changed since the last
// look (for the rows that light up or flash), and the share the biggest holders keep.
import type { MemeHolder, MemeLaunch } from './types'

export const DAY_MS = 24 * 3600_000

/** It traded in the last 24 h (as far as the API knows its last trade). */
export function tradedToday(l: Pick<MemeLaunch, 'lastTradeAt'>, now: number): boolean {
	const at = l.lastTradeAt ? Date.parse(l.lastTradeAt) : NaN
	return Number.isFinite(at) && now - at < DAY_MS
}

/** Coins the launchpad doesn't warn about, with a market cap, once each. */
function trusted(items: MemeLaunch[]): MemeLaunch[] {
	const seen = new Set<string>()
	return items.filter((l) => !l.warning && (l.mcapUsd ?? 0) > 0 && !seen.has(l.id) && !!seen.add(l.id))
}

/** The biggest coins by market cap, none the launchpad warns about. */
export function biggest(items: MemeLaunch[], n = 5): MemeLaunch[] {
	return trusted(items)
		.sort((a, b) => b.mcapUsd! - a.mcapUsd!)
		.slice(0, n)
}

/** Coins that traded in the last 24 h, most traded first (by 24 h volume, then market cap), none the launchpad warns about. */
export function tradedTodayLeaders(items: MemeLaunch[], now: number, n = 5): MemeLaunch[] {
	return trusted(items)
		.filter((l) => tradedToday(l, now))
		.sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0) || b.mcapUsd! - a.mcapUsd!)
		.slice(0, n)
}

/** How a coin's market cap moved between two reads: 'up', 'down', or nothing when it didn't (or one is unknown). */
export function moved(before: number | undefined, after: number | undefined): 'up' | 'down' | undefined {
	if (before === undefined || after === undefined || !Number.isFinite(before) || !Number.isFinite(after)) return undefined
	// Below a hundredth of a percent is the same figure on screen.
	if (Math.abs(after - before) <= Math.abs(before) * 1e-4) return undefined
	return after > before ? 'up' : 'down'
}

/**
 * What changed between two reads of a list: the coins that weren't in it before (new) and those whose market cap moved.
 * The first read has nothing to compare with: nothing is new then.
 */
export function changes(before: MemeLaunch[] | undefined, after: MemeLaunch[]): { fresh: Set<string>; moves: Map<string, 'up' | 'down'> } {
	const fresh = new Set<string>()
	const moves = new Map<string, 'up' | 'down'>()
	if (!before) return { fresh, moves }
	const old = new Map(before.map((l) => [l.id, l]))
	for (const l of after) {
		const was = old.get(l.id)
		if (!was) fresh.add(l.id)
		else {
			const m = moved(was.mcapUsd, l.mcapUsd)
			if (m) moves.set(l.id, m)
		}
	}
	return { fresh, moves }
}

/** What the ten biggest holders keep, as a fraction, leaving out the curve and the pool (they hold for everyone). */
export function topTenShare(holders: MemeHolder[]): number | undefined {
	const people = holders.filter((h) => h.tag !== 'curve' && h.tag !== 'pool')
	if (!people.length) return undefined
	return people
		.slice()
		.sort((a, b) => b.share - a.share)
		.slice(0, 10)
		.reduce((sum, h) => sum + h.share, 0)
}

/** The ticker's line for a trade, side apart so it can be coloured: who, "bought"/"sold", "0.5 INJ of NINJA". */
export function tradeWords(t: { side: 'buy' | 'sell'; quoteAmount: string; quoteSymbol: string; coin: { symbol: string } }, amount: (v: string) => string) {
	return { verb: t.side === 'buy' ? 'bought' : 'sold', what: `${amount(t.quoteAmount)} ${t.quoteSymbol} of ${t.coin.symbol}` }
}
