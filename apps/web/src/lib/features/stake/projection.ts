// What staking earns over time, for the page's figures and its projection chart. Floats: these are estimates shown to the
// user at today's rate, never amounts that go on chain.

const DAY_MS = 86_400_000
export const YEAR_DAYS = 365

/** What a yearly amount comes to per day, week, month and year. A month is a twelfth of the year, a week 7 of its 365 days. */
export function perPeriod(yearly: number) {
	return { day: yearly / YEAR_DAYS, week: (yearly * 7) / YEAR_DAYS, month: yearly / 12, year: yearly }
}

/** What stake earns a year: each stake at its own APR (fraction, after its validator's commission). */
export const yearlyEarnings = (stakes: { amount: number; apr: number }[]) => stakes.reduce((sum, s) => sum + s.amount * s.apr, 0)

/**
 * What stakes pay a year (fraction): `all` of them together, and only those that `pay` anything, which is what more stake
 * would get. The same unless some of it is with a validator that pays nothing. Undefined without such stake.
 */
export function stakeRates(stakes: { amount: number; apr: number }[]): { all?: number; pay?: number } {
	const yearly = yearlyEarnings(stakes)
	const sum = (list: { amount: number }[]) => list.reduce((total, s) => total + s.amount, 0)
	const [all, pay] = [sum(stakes), sum(stakes.filter((s) => s.apr > 0))]
	return { all: all > 0 ? yearly / all : undefined, pay: pay > 0 ? yearly / pay : undefined }
}

export type Projection = {
	/** One point a month from `start` (ms), the first one now. */
	times: number[]
	/** What was put in, at each point: the amount, flat. */
	principal: number[]
	/** What it has earned by each point. */
	earned: number[]
	/** What it has earned at the end. */
	total: number
}

/** `start` plus `months` calendar months, at the same time of day (the 31st becomes the month's last day). */
export function addMonths(start: number, months: number): number {
	const d = new Date(start)
	const day = d.getDate()
	d.setDate(1)
	d.setMonth(d.getMonth() + months)
	const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
	d.setDate(Math.min(day, last))
	return d.getTime()
}

/**
 * `amount` staked for `years` at `apr` (fraction): simple interest (rewards left aside), or with the rewards restaked
 * at the end of every month (monthly compounding at apr / 12).
 */
export function project(amount: number, apr: number, years: number, compound: boolean, start = Date.now()): Projection {
	const months = Math.max(0, Math.round(years * 12))
	const safe = Number.isFinite(amount) && amount > 0 ? amount : 0
	const rate = Number.isFinite(apr) && apr > 0 ? apr : 0
	const times: number[] = []
	const principal: number[] = []
	const earned: number[] = []
	for (let m = 0; m <= months; m++) {
		times.push(addMonths(start, m))
		principal.push(safe)
		earned.push(compound ? safe * ((1 + rate / 12) ** m - 1) : (safe * rate * m) / 12)
	}
	return { times, principal, earned, total: earned.at(-1) ?? 0 }
}

/** How far along a wait of `days` that ends at `end` (ms) is, from 0 to 1. */
export function progress(end: number, days: number, now = Date.now()): number {
	const length = days * DAY_MS
	if (length <= 0) return 1
	return Math.min(1, Math.max(0, 1 - (end - now) / length))
}
