// Where a Hydro Lending asset's interest rate goes as more of it is lent out. The loan contract sets the borrow rate from
// utilisation alone, on two straight lines meeting at the target (asset config: min, target and max borrower rate, target
// utilisation; docs/research/hydro.md §2a). Checked on 2026-12-25 against all seven assets' live rates: within 0.1 %, and
// USDT, lent out past 100 %, follows the upper line on past its end. Lenders get the borrow rate on what is lent out, less
// the contract's fee. The page still checks each asset's model against its live rate before it draws the curve (`fits`).
import { wasmQuery } from '$lib/injective/rpc'
import { LOAN, type AssetKey, type LendMarket } from './lending'

export type RateModel = {
	minRate: number
	targetRate: number
	maxRate: number
	targetUtilization: number
	/** The share of interest the contract keeps. */
	feeRatio: number
}

/** The yearly borrow rate (APR) at utilisation `u`. */
export function borrowRate(m: RateModel, u: number): number {
	const used = Math.max(0, u)
	if (used <= m.targetUtilization) return m.minRate + ((m.targetRate - m.minRate) * used) / (m.targetUtilization || 1)
	return m.targetRate + ((m.maxRate - m.targetRate) * (used - m.targetUtilization)) / (1 - m.targetUtilization || 1)
}

/** The yearly supply rate (APR) at utilisation `u`: interest paid on what is lent out, less the fee. */
export const supplyRate = (m: RateModel, u: number) => borrowRate(m, u) * Math.max(0, u) * (1 - m.feeRatio)

/** A yearly rate compounded daily, as Hydro shows its APYs (and as the API's supplyApy and borrowApy are). */
export const apy = (rate: number) => (1 + rate / 365) ** 365 - 1

/**
 * Utilisation once `action` of `amount` (base units) goes through, for the rate it would bring (display only). What is
 * lent out is taken from the contract's own utilisation, which can pass 100 % (the API caps its borrowed total there).
 */
export function utilizationAfter(market: LendMarket, action: 'supply' | 'withdraw' | 'borrow' | 'repay', amount: bigint): number {
	const supplied = Number(BigInt(market.totalSupplied))
	const change = Number(amount)
	if (!(supplied > 0)) return market.utilization
	let borrowed = market.utilization * supplied
	let pool = supplied
	if (action === 'supply') pool += change
	else if (action === 'withdraw') pool -= change
	else if (action === 'borrow') borrowed += change
	else borrowed = Math.max(0, borrowed - change)
	if (pool <= 0) return borrowed > 0 ? 1 : 0
	return borrowed / pool
}

/** The model reproduces the asset's live borrow APY within 5 %: only then is its curve drawn. */
export function fits(m: RateModel, market: LendMarket): boolean {
	const model = apy(borrowRate(m, market.utilization))
	return market.borrowApy > 0 && Math.abs(model / market.borrowApy - 1) <= 0.05
}

/** How the loan contract names an asset, as the app's denom (the API's `denom`). */
const denomOf = (key: AssetKey) => ('cw20' in key ? `cw20:${key.cw20}` : key.native)

type AssetConfig = {
	denom: AssetKey
	min_borrower_interest_rate: string
	max_borrower_interest_rate: string
	target_borrower_interest_rate: string
	target_utilization_ratio: string
	interest_fee_ratio: string
}

/** Every asset's rate model, by denom, from the loan contract (one query). */
export async function loadRateModels(): Promise<Record<string, RateModel>> {
	const { asset_configs } = await wasmQuery<{ asset_configs: AssetConfig[] }>(LOAN, { asset_configs: {} })
	const models: Record<string, RateModel> = {}
	for (const c of asset_configs) {
		const model = {
			minRate: Number(c.min_borrower_interest_rate),
			targetRate: Number(c.target_borrower_interest_rate),
			maxRate: Number(c.max_borrower_interest_rate),
			targetUtilization: Number(c.target_utilization_ratio),
			feeRatio: Number(c.interest_fee_ratio),
		}
		if (Object.values(model).every(Number.isFinite) && model.targetUtilization > 0 && model.targetUtilization < 1) models[denomOf(c.denom)] = model
	}
	return models
}
