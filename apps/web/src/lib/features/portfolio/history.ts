// Net worth over time: what the account holds now, at the prices of then (transfers and trades in between aren't known
// here, so they aren't counted). Every holding with a value now is a piece; a piece in a token follows that token's
// price, a piece in dollars (perps' margin and PnL, open orders) stays as it is.
import type { PortfolioSection } from '$lib/portfolio/types'
import type { WalletRow } from './networth'

/** Where a piece is held: the wallet, or the category of the section that holds it. */
export type Place = 'wallet' | Exclude<PortfolioSection['key'], 'nfts'>

export type Piece = {
	/** USD now; negative for a debt. */
	usd: number
	place: Place
	/** The token it is an amount of. */
	denom?: string
	/** Its value doesn't follow a token's price. */
	dollars?: boolean
	/** What it is, when it's in no token ("Limit orders"). */
	label?: string
}

/** What /api/tokens/history answers: USD per whole token at each time, null before a token's first known price. */
export type PriceHistory = { times: number[]; prices: Record<string, (number | null)[]> }

/**
 * Every priced holding once: wallet rows that no section counts, and every section's holdings with a value. A perps
 * position's margin and PnL, and what orders hold, are dollars; everything else is an amount of a token.
 */
export function piecesOf(rows: WalletRow[], sections: PortfolioSection[]): Piece[] {
	const pieces: Piece[] = rows.flatMap((r) => (r.countedIn || r.usd === undefined ? [] : [{ usd: r.usd, place: 'wallet' as const, denom: r.token.denom }]))
	for (const s of sections) {
		if (s.key === 'nfts') continue
		const place = s.key
		for (const h of s.holdings) {
			if (h.usd === undefined || !Number.isFinite(h.usd)) continue
			if (!h.denom) pieces.push({ usd: h.usd, place, dollars: true, label: s.title })
			else pieces.push(place === 'trading' ? { usd: h.usd, place, denom: h.denom, dollars: true } : { usd: h.usd, place, denom: h.denom })
		}
	}
	return pieces
}

/** The denoms whose history matters most: those of the most valuable token pieces (debts by their size), at most `max`. */
export function topDenoms(pieces: Piece[], max = 40): string[] {
	const size = new Map<string, number>()
	for (const p of pieces) if (p.denom && !p.dollars) size.set(p.denom, (size.get(p.denom) ?? 0) + Math.abs(p.usd))
	return [...size].sort((a, b) => b[1] - a[1]).slice(0, max).map(([denom]) => denom)
}

/**
 * Each time's price over the latest one, so a piece's value then is its value now × this. Before a token's first known
 * price its first price counts; a gap takes the price before it. Undefined when the token has no usable price.
 */
export function ratios(prices: (number | null)[]): number[] | undefined {
	const known = prices.filter((p): p is number => p !== null && Number.isFinite(p) && p > 0)
	const first = known[0]
	const last = known.at(-1)
	if (first === undefined || last === undefined) return undefined
	let before = first
	return prices.map((p) => {
		if (p !== null && Number.isFinite(p) && p > 0) before = p
		return before / last
	})
}

type WorthOverTime = {
	/** Net worth at each of the history's times. */
	values: number[]
	/** USD now of the token pieces whose token has no history (counted at today's value all along). */
	uncovered: number
	/** USD of every piece, debts by their size: what `uncovered` is a share of. */
	gross: number
}

/**
 * Net worth at each time of `history`: every piece's value now × its token's price then over its price at the end, so
 * the last point is today's worth even where the price list and the history differ a little. Dollars, and tokens
 * without a history, count as they are now.
 */
export function worthOverTime(pieces: Piece[], history: PriceHistory): WorthOverTime {
	const cache = new Map<string, number[] | undefined>()
	const ratiosOf = (denom: string) => {
		if (!cache.has(denom)) cache.set(denom, history.prices[denom] ? ratios(history.prices[denom]) : undefined)
		return cache.get(denom)
	}
	const values = history.times.map(() => 0)
	let uncovered = 0
	let gross = 0
	for (const p of pieces) {
		gross += Math.abs(p.usd)
		const follows = p.denom && !p.dollars ? ratiosOf(p.denom) : undefined
		if (p.denom && !p.dollars && !follows) uncovered += Math.abs(p.usd)
		for (let i = 0; i < values.length; i++) values[i]! += p.usd * (follows?.[i] ?? 1)
	}
	return { values, uncovered, gross }
}

/** From the first value to the `at`-th (default the last): in dollars, and as a fraction of the first (undefined from 0). */
export function changeOf(values: number[], at = values.length - 1): { usd: number; pct: number | undefined } | undefined {
	const first = values[0]
	const then = values[at]
	if (first === undefined || then === undefined || values.length < 2) return undefined
	return { usd: then - first, pct: first === 0 ? undefined : (then - first) / Math.abs(first) }
}
