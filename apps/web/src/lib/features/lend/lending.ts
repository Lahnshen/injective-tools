// Hydro Lending on Injective mainnet: one pooled market contract ("loan"), every asset addressed by its denom key.
// Market and account data come from the app's API (/api/lend, apps/api/src/routes/lend.ts); messages (lending-msgs.ts) are
// exactly those of docs/research/hydro.md §2b. Risk math mirrors the contract's: borrow limit = Σ deposits × borrowable
// LTV, liquidation threshold = Σ deposits × liquidation LTV, all valued at the contract's own prices.
import { apiGet } from '$lib/api'
import { toHuman } from '$lib/format'

export const LOAN = 'inj1nuw6ala2ra7t457tg4g04k67r94v55mdyq9klr'

/** How the loan contract names an asset. */
export type AssetKey = { native: string } | { cw20: string }

/** GET /api/lend/markets → markets[] (see the API for each field). Amounts are base units. */
export type LendMarket = {
	denom: string
	assetKey: AssetKey
	symbol: string
	decimals: number
	supplyApy: number
	borrowApy: number
	utilization: number
	totalSupplied: string
	totalBorrowed: string
	borrowableLtv: number
	liquidationLtv: number
	depositAllowed: boolean
	borrowAllowed: boolean
	withdrawAllowed: boolean
	repayAllowed: boolean
	minDeposit: string
	minBorrow: string
	collateralCapacity: string
	loanCutoffRatio: number
	priceUsd?: number
}

export type LendPosition = { denom: string; assetKey: AssetKey; amount: string; usd: number; priceUsd: number }

/** GET /api/lend/account/:address. */
export type LendAccount = {
	accountIndex: number
	isLiquidating: boolean
	deposits: LendPosition[]
	debts: LendPosition[]
	collateralUsd: number
	debtUsd: number
	borrowLimitUsd: number
	liquidationThresholdUsd: number
	health: number | null
}

export const loadMarkets = () => apiGet<{ markets: LendMarket[]; liquidationActive: boolean }>('/lend/markets')
/** `fresh` skips the API's 10 s cache (right after a tx). */
export const loadAccount = (address: string, fresh = false) => apiGet<LendAccount>(`/lend/account/${address}${fresh ? '?fresh=1' : ''}`)

/** Markets at or above this utilization have (almost) nothing left to withdraw. */
export const FULLY_USED = 0.99
/** Borrows (and withdrawals backing a loan) are kept this far under the borrow limit. */
export const SAFETY_MARGIN = 0.05

export const isCw20 = (key: AssetKey): key is { cw20: string } => 'cw20' in key

/** USD of a base-unit amount at the market's price (display and risk estimates only). */
export const usdOf = (market: LendMarket, raw: bigint) => Number(toHuman(raw, market.decimals)) * (market.priceUsd ?? 0)

export const positionOf = (list: LendPosition[] | undefined, denom: string) => BigInt(list?.find((p) => p.denom === denom)?.amount ?? '0')

/** What withdrawing everything leaves behind: a few gwei of interest, worth under a hundredth of a cent. Not shown. */
export const isDust = (p: LendPosition) => p.priceUsd > 0 && p.usd < 0.0001

// --- Risk after an action ------------------------------------------------------------------------------------------

export type Action = 'supply' | 'withdraw' | 'borrow' | 'repay'

export type Risk = {
	collateralUsd: number
	debtUsd: number
	borrowLimitUsd: number
	liquidationThresholdUsd: number
	/** debt / borrow limit; undefined with no borrow limit (and no debt). */
	limitUsed: number | undefined
	/** liquidation threshold / debt; undefined without debt. */
	health: number | undefined
}

const risk = (collateralUsd: number, debtUsd: number, borrowLimitUsd: number, liquidationThresholdUsd: number): Risk => ({
	collateralUsd,
	debtUsd,
	borrowLimitUsd,
	liquidationThresholdUsd,
	limitUsed: borrowLimitUsd > 0 ? debtUsd / borrowLimitUsd : debtUsd > 0 ? Infinity : undefined,
	health: debtUsd > 0 ? liquidationThresholdUsd / debtUsd : undefined,
})

export const currentRisk = (a: LendAccount | undefined): Risk => (a ? risk(a.collateralUsd, a.debtUsd, a.borrowLimitUsd, a.liquidationThresholdUsd) : risk(0, 0, 0, 0))

/** What's left of a USD figure: 0 for the rounding error of floats that should cancel out. */
const rest = (usd: number) => (usd < 1e-6 ? 0 : usd)

/**
 * The price to work out an account's limits with: the one its own figures use where it holds the asset, which may be some
 * seconds older than the market's. Repaying a whole loan must come out as no debt, not as a cent of it, and the most that
 * can be borrowed must not come out as over the limit.
 */
const priceFor = (a: LendAccount | undefined, m: LendMarket) => [...(a?.deposits ?? []), ...(a?.debts ?? [])].find((p) => p.denom === m.denom)?.priceUsd || m.priceUsd

/** The account's risk once `action` of `raw` `market` goes through, at the contract's prices and LTVs. */
export function riskAfter(a: LendAccount | undefined, market: LendMarket, action: Action, raw: bigint): Risk {
	const now = currentRisk(a)
	const usd = usdOf({ ...market, priceUsd: priceFor(a, market) }, raw)
	switch (action) {
		case 'supply':
			return risk(now.collateralUsd + usd, now.debtUsd, now.borrowLimitUsd + usd * market.borrowableLtv, now.liquidationThresholdUsd + usd * market.liquidationLtv)
		case 'withdraw':
			return risk(
				rest(now.collateralUsd - usd),
				now.debtUsd,
				rest(now.borrowLimitUsd - usd * market.borrowableLtv),
				rest(now.liquidationThresholdUsd - usd * market.liquidationLtv),
			)
		case 'borrow':
			return risk(now.collateralUsd, now.debtUsd + usd, now.borrowLimitUsd, now.liquidationThresholdUsd)
		case 'repay':
			return risk(now.collateralUsd, rest(now.debtUsd - usd), now.borrowLimitUsd, now.liquidationThresholdUsd)
	}
}

/**
 * Base units of `m` worth `usd` to this account (rounded down); 0 when the price is unknown. Only for limits (max
 * borrow/withdraw): prices are floats, so these are estimates, and the safety margin absorbs the rounding.
 */
function rawForUsd(a: LendAccount | undefined, m: LendMarket, usd: number): bigint {
	const priceUsd = priceFor(a, m)
	if (!(usd > 0) || !priceUsd) return 0n
	const human = usd / priceUsd
	const [whole = '0', frac = ''] = human.toFixed(Math.min(m.decimals, 12)).split('.')
	return BigInt(whole) * 10n ** BigInt(m.decimals) + BigInt((frac + '0'.repeat(m.decimals)).slice(0, m.decimals) || '0')
}

const min = (...xs: bigint[]) => xs.reduce((m, x) => (x < m ? x : m))
const atLeast0 = (x: bigint) => (x > 0n ? x : 0n)

/** Liquidity left in the pool: supplied − borrowed. */
export const available = (m: LendMarket) => atLeast0(BigInt(m.totalSupplied) - BigInt(m.totalBorrowed))

/** What the account's borrow limit alone still allows of `m`, with the safety margin (the market's own caps aside). */
export function borrowRoom(a: LendAccount | undefined, m: LendMarket): bigint {
	const now = currentRisk(a)
	return rawForUsd(a, m, now.borrowLimitUsd * (1 - SAFETY_MARGIN) - now.debtUsd)
}

/** Most that can be borrowed now: under the borrow limit with the safety margin, the pool's cutoff and liquidity. */
export function maxBorrow(a: LendAccount | undefined, m: LendMarket): bigint {
	// The contract refuses borrows past loan_cutoff_ratio of the supply (Hydro's app caps the same way).
	const supplied = BigInt(m.totalSupplied)
	const cutoff = (supplied * BigInt(Math.round(m.loanCutoffRatio * 1e6))) / 1_000_000n
	return atLeast0(min(borrowRoom(a, m), cutoff - BigInt(m.totalBorrowed), available(m)))
}

/**
 * Most of a deposit that can be withdrawn now: the deposit, the pool's liquidity, and — with a loan — what keeps the
 * debt under the remaining borrow limit with the safety margin.
 */
export function maxWithdraw(a: LendAccount | undefined, m: LendMarket): bigint {
	const deposit = positionOf(a?.deposits, m.denom)
	const now = currentRisk(a)
	let cap = min(deposit, available(m))
	if (now.debtUsd > 0) {
		if (m.borrowableLtv <= 0) return cap
		// limit − usd × ltv ≥ debt / (1 − margin)  ⇒  usd ≤ (limit − debt / (1 − margin)) / ltv
		cap = min(cap, atLeast0(rawForUsd(a, m, (now.borrowLimitUsd - now.debtUsd / (1 - SAFETY_MARGIN)) / m.borrowableLtv)))
	}
	return cap
}
