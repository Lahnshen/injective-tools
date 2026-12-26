// The figures at the top of the Lend page: the market's totals, and an account's net worth, health and interest. USD values
// are display numbers, worked out from the contract's prices like the account's own figures (lending.ts).
import { SAFETY_MARGIN, available, usdOf, type LendAccount, type LendMarket } from './lending'

/** Under this health the page warns: close to liquidation (1.00). */
export const DANGER_HEALTH = 1.2
/** Under this the health shows as a caution. */
const CAUTION_HEALTH = 1.5

export const healthTone = (health: number | undefined) => (health === undefined ? 'default' : health < DANGER_HEALTH ? 'short' : health < CAUTION_HEALTH ? 'warning' : 'long')

/** What the market holds and lends out, and what is still there to borrow (within each pool's loan cutoff), in USD. */
export function marketTotals(markets: LendMarket[]) {
	let supplied = 0
	let borrowed = 0
	let borrowable = 0
	for (const m of markets) {
		supplied += usdOf(m, BigInt(m.totalSupplied))
		borrowed += usdOf(m, BigInt(m.totalBorrowed))
		if (!m.borrowAllowed) continue
		// The contract refuses borrows past loan_cutoff_ratio of the supply, as maxBorrow does.
		const cutoff = (BigInt(m.totalSupplied) * BigInt(Math.round(m.loanCutoffRatio * 1e6))) / 1_000_000n - BigInt(m.totalBorrowed)
		const left = cutoff < available(m) ? cutoff : available(m)
		if (left > 0n) borrowable += usdOf(m, left)
	}
	return { supplied, borrowed, borrowable }
}

/** The market that pays lenders most, by `yieldOf` (a market whose yield isn't known yet is skipped). */
export function bestSupply(markets: LendMarket[], yieldOf: (m: LendMarket) => number | undefined): { market: LendMarket; apy: number } | undefined {
	let best: { market: LendMarket; apy: number } | undefined
	for (const market of markets) {
		const apy = yieldOf(market)
		if (market.depositAllowed && apy !== undefined && (!best || apy > best.apy)) best = { market, apy }
	}
	return best
}

/**
 * How close the account is to liquidation, for a bar that ends at the liquidation point: how much of it the loans take
 * (`used`), where the borrow limit stands on it (`limit`), and what can still be borrowed under the limit with the
 * safety margin the form keeps (`room`, USD).
 */
export function healthGauge(a: LendAccount) {
	const end = a.liquidationThresholdUsd
	return {
		used: end > 0 ? Math.min(1, a.debtUsd / end) : a.debtUsd > 0 ? 1 : 0,
		limit: end > 0 ? Math.min(1, a.borrowLimitUsd / end) : 1,
		room: Math.max(0, a.borrowLimitUsd * (1 - SAFETY_MARGIN) - a.debtUsd),
	}
}

/**
 * What the account earns on its deposits minus what its loans cost, in USD a year and a day, at today's APYs, and as a
 * share of its net worth (undefined when that isn't positive). Undefined while a deposit's yield isn't known.
 */
export function interest(a: LendAccount, marketOf: (denom: string) => LendMarket | undefined, supplyYield: (m: LendMarket) => number | undefined) {
	let year = 0
	for (const p of a.deposits) {
		const m = marketOf(p.denom)
		const apy = m ? supplyYield(m) : 0
		if (apy === undefined) return undefined
		year += p.usd * apy
	}
	for (const p of a.debts) year -= p.usd * (marketOf(p.denom)?.borrowApy ?? 0)
	const net = a.collateralUsd - a.debtUsd
	return { year, day: year / 365, onNet: net > 0 ? year / net : undefined }
}
