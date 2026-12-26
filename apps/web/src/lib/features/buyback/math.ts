// Small calculations and formatting for the BuyBack page. Amounts are INJ base units (bigint); USD values are display
// numbers only.
import { toHuman } from '$lib/format'
import { INJ_DECIMALS } from '$lib/injective/config'
import type { BuybackRound, HistoryRound, Phase, PricedCoin } from './types'

export const ONE_INJ = 10n ** BigInt(INJ_DECIMALS)

/** The round's phase at `now`, so countdowns that run out flip it without waiting for the next poll. */
export function phaseAt(round: BuybackRound, now: number): Phase {
	if (now < Date.parse(round.commitStart)) return 'upcoming'
	if (now < Date.parse(round.commitEnd)) return 'open'
	if (now < Date.parse(round.auctionEnd)) return 'closed'
	return 'settled'
}

/** INJ base units as a display number (USD maths only, never sent on chain). */
export const injNumber = (raw: bigint | string) => Number(toHuman(raw, INJ_DECIMALS))

/**
 * The USD value `commit` INJ would get from a basket worth `basketUsd` when `total` INJ is committed in all (the user's
 * commit included): the contract pays each participant basket × deposit / total.
 */
export function shareUsd(basketUsd: number, commit: bigint, total: bigint): number | undefined {
	if (commit <= 0n || total <= 0n) return undefined
	return (basketUsd * injNumber(commit)) / injNumber(total)
}

/**
 * What `deposit` INJ committed to the round is worth of its basket at today's prices, as things stand (the share
 * shrinks as others commit). The page's and the portfolio's figure; undefined without prices.
 */
export function basketShareUsd(round: BuybackRound, deposit: bigint): number | undefined {
	return round.basketUsd === null ? undefined : shareUsd(round.basketUsd, deposit, BigInt(round.totalCommitted))
}

/** The fraction `part` is of `whole`. */
export const fraction = (part: bigint, whole: bigint) => (whole > 0n ? injNumber(part) / injNumber(whole) : 0)

/** Sum of the known USD values; undefined when none is known. */
export function sumUsd(coins: PricedCoin[]): number | undefined {
	const priced = coins.filter((c) => c.usd !== undefined)
	return priced.length ? priced.reduce((sum, c) => sum + c.usd!, 0) : undefined
}

/** Time left as "2d 4h 12m", or "12m 30s" in the last hour; "0s" once it's over. */
export function countdown(ms: number): string {
	const s = Math.max(0, Math.floor(ms / 1000))
	const [d, h, m] = [Math.floor(s / 86_400), Math.floor((s % 86_400) / 3600), Math.floor((s % 3600) / 60)]
	if (d) return `${d}d ${h}h ${m}m`
	if (h) return `${h}h ${m}m`
	return `${m ? `${m}m ` : ''}${s % 60}s`
}

/** How far `now` is through the window from `start` to `end` (0–1). */
export function progress(start: string, end: string, now: number): number {
	const [a, b] = [Date.parse(start), Date.parse(end)]
	return b > a ? Math.min(1, Math.max(0, (now - a) / (b - a))) : 1
}

/**
 * What the round would return as things stand: its basket against the INJ committed, both at today's prices (basket ÷
 * committed INJ's worth − 1). Undefined without prices or commits.
 */
export function expectedReturn(round: BuybackRound): number | undefined {
	const committed = injNumber(round.totalCommitted)
	if (round.basketUsd === null || !round.injPriceUsd || !(committed > 0)) return undefined
	return round.basketUsd / (committed * round.injPriceUsd) - 1
}

/** What a finished round returned: its basket against the INJ bid, both at the auction's prices. */
export const roundReturn = (r: HistoryRound) => (r.basketUsd !== null && r.winningBidUsd ? r.basketUsd / r.winningBidUsd - 1 : undefined)
