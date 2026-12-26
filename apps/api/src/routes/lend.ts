import { Hono } from 'hono'
import { isAccountAddress } from '../lib/address'
import { cached, firstIn, invalidate } from '../lib/cache'
import { getJson, UpstreamError, wasmQuery } from '../lib/http'
import { getPrices } from '../lib/tokens/prices'
import { lookupTokens } from '../lib/tokens/resolve'

// /api/lend — Hydro Protocol (docs/research/hydro.md). Hydro's app API sends no CORS headers, so its numbers come
// through here; the lending market is read from the chain (LCD smart queries).
//   GET /hydro/apr          { hinjHdroApr, farmApr? }  decimals (0.073 = 7.3%)
//   GET /markets            { markets: LendMarket[], liquidationActive }
//   GET /account/:address   LendAccount  (the owner's account_index from owner_state); ?fresh=1 skips the cache (after a tx)
export const router = new Hono()

/** Hydro Lending's market contract ("loan"): one pooled market, every asset addressed by its denom key. */
const LOAN = 'inj1nuw6ala2ra7t457tg4g04k67r94v55mdyq9klr'
const HYDRO_APP_API = 'https://app.hydroprotocol.finance/api'

// --- APRs ----------------------------------------------------------------------------------------------------------

// Only what can't be worked out from the chain: hINJ's rewards when taken in HDRO, and fhINJ's farm yield. Hydro's INJ
// staking APRs aren't passed on: they're a point higher than what hINJ and yINJ pay (the web app computes those).
type HydroApr = { hinjHdroApr: number; farmApr?: number }

const num = (value: unknown): number | undefined => {
	const n = Number(value)
	return value !== undefined && value !== null && value !== '' && Number.isFinite(n) ? n : undefined
}

async function loadApr(): Promise<HydroApr> {
	const [lsd, farm] = await Promise.allSettled([
		getJson<{ lsd_hydro_reward_apr: string }>(`${HYDRO_APP_API}/lsd`),
		getJson<{ farm_apr: string }>(`${HYDRO_APP_API}/farm`),
	])
	if (lsd.status === 'rejected') throw lsd.reason
	const hinjHdroApr = num(lsd.value.lsd_hydro_reward_apr)
	if (hinjHdroApr === undefined) throw new UpstreamError('Hydro’s APR API answered without an APR.')
	return { hinjHdroApr, farmApr: farm.status === 'fulfilled' ? num(farm.value.farm_apr) : undefined }
}

router.get('/hydro/apr', async (c) => c.json(await cached('lend:hydro:apr', 10 * 60_000, loadApr)))

// --- Markets -------------------------------------------------------------------------------------------------------

/** How the loan contract names an asset. */
type AssetKey = { native: string } | { cw20: string }

type AssetConfig = {
	denom: AssetKey
	borrowable_ltv: string
	liquidation_ltv: string
	is_deposit_allowed: boolean
	is_borrow_allowed: boolean
	is_withdraw_allowed: boolean
	is_repay_allowed: boolean
	decimals: number
	min_deposit_amount: string
	min_borrow_amount: string
	collateral_capacity: string
	loan_cutoff_ratio: string
}

type AssetState = {
	denom: AssetKey
	borrower_interest_rate: string
	depositor_interest_rate: string
	collateral: { amount: string }
	debt: { amount: string }
	utilization_ratio: string
}

export type LendMarket = {
	/** The app's denom: the bank denom, or 'cw20:<addr>' for CW20 assets (hINJ, fhINJ). */
	denom: string
	assetKey: AssetKey
	symbol: string
	decimals: number
	/** Base interest only, as APY from the contract's annual rates with daily compounding (as Hydro's app shows it). */
	supplyApy: number
	borrowApy: number
	utilization: number
	/** Base units. */
	totalSupplied: string
	totalBorrowed: string
	borrowableLtv: number
	liquidationLtv: number
	depositAllowed: boolean
	borrowAllowed: boolean
	withdrawAllowed: boolean
	repayAllowed: boolean
	/** Base units. */
	minDeposit: string
	minBorrow: string
	/** Most that can be supplied in total (base units). */
	collateralCapacity: string
	/** Borrows stop once total borrowed reaches this share of total supplied (Hydro's app caps borrows with it). */
	loanCutoffRatio: number
	/** The loan contract's own price (what it values collateral and debt at), else the app's. */
	priceUsd?: number
}

/** Symbols of the market's assets (hydro.md §2a); any asset added later is looked up in the app's registry. */
const SYMBOLS: Record<string, string> = {
	inj: 'INJ',
	'erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a': 'USDC',
	peggy0xdAC17F958D2ee523a2206206994597C13D831ec7: 'USDT',
	'factory/inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw/hdro': 'HDRO',
	'factory/inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw/yINJ': 'yINJ',
	'cw20:inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc': 'hINJ',
	'cw20:inj1mgvmfup2878hdvt7gvxnpwwehh8rta4shnltkc': 'fhINJ',
}

/** The app's denom for a loan-contract asset key. */
const denomOf = (key: AssetKey) => ('native' in key ? key.native : `cw20:${key.cw20}`)

/** Hydro's app: APY = (1 + r/365)^365 − 1. */
const apy = (rate: number) => (1 + rate / 365) ** 365 - 1

async function loadMarkets(): Promise<{ markets: LendMarket[]; liquidationActive: boolean }> {
	const [{ asset_configs: configs }, { asset_states: states }, liquidation] = await Promise.all([
		wasmQuery<{ asset_configs: AssetConfig[] }>(LOAN, { asset_configs: {} }),
		wasmQuery<{ asset_states: AssetState[] }>(LOAN, { asset_states: {} }),
		wasmQuery<{ is_active: boolean }>(LOAN, { liquidation_config: {} }),
	])
	const denoms = configs.map((cfg) => denomOf(cfg.denom))
	// One price failing shouldn't hide the market: that asset falls back to the app's price.
	const contractPrices = await Promise.all(
		configs.map((cfg) => wasmQuery<{ price: string }>(LOAN, { usd_price: { denom: cfg.denom } }).then((r) => num(r.price), () => undefined)),
	)
	// The app's registry and prices take a while when cold: only asked for what the lists above don't cover.
	const unknown = denoms.filter((d) => !SYMBOLS[d])
	const noPrices: Record<string, number> = {}
	const [resolved, hubPrices] = await Promise.all([
		// lookupTokens leaves out what the chain couldn't answer right now: those show their denom, nothing is guessed.
		unknown.length ? lookupTokens(unknown) : [],
		contractPrices.includes(undefined) ? getPrices().catch(() => noPrices) : noPrices,
	])
	const symbolOf = (denom: string) => SYMBOLS[denom] ?? resolved.find((t) => t?.denom === denom)?.symbol ?? denom
	const stateOf = new Map(states.map((s) => [denomOf(s.denom), s]))

	const markets = configs.map((cfg, i): LendMarket => {
		const denom = denoms[i]!
		const state = stateOf.get(denom)
		const supplied = BigInt(state?.collateral.amount ?? '0')
		const debt = BigInt(state?.debt.amount ?? '0')
		return {
			denom,
			assetKey: cfg.denom,
			symbol: symbolOf(denom),
			decimals: cfg.decimals,
			supplyApy: apy(num(state?.depositor_interest_rate) ?? 0),
			borrowApy: apy(num(state?.borrower_interest_rate) ?? 0),
			utilization: num(state?.utilization_ratio) ?? 0,
			totalSupplied: supplied.toString(),
			// Hydro's app shows min(debt, collateral): debt can run past deposits while interest accrues.
			totalBorrowed: (debt < supplied ? debt : supplied).toString(),
			borrowableLtv: Number(cfg.borrowable_ltv),
			liquidationLtv: Number(cfg.liquidation_ltv),
			depositAllowed: cfg.is_deposit_allowed,
			borrowAllowed: cfg.is_borrow_allowed,
			withdrawAllowed: cfg.is_withdraw_allowed,
			repayAllowed: cfg.is_repay_allowed,
			minDeposit: cfg.min_deposit_amount,
			minBorrow: cfg.min_borrow_amount,
			collateralCapacity: cfg.collateral_capacity,
			loanCutoffRatio: Number(cfg.loan_cutoff_ratio),
			priceUsd: contractPrices[i] ?? hubPrices[denom],
		}
	})
	return { markets, liquidationActive: liquidation.is_active }
}

router.get('/markets', async (c) => c.json(await cached('lend:markets', 60_000, loadMarkets)))

// --- Account -------------------------------------------------------------------------------------------------------

/** One asset's line in account_state: amounts in base units, value and price in USD (the contract's prices). */
type PositionState = { amount: string; value: string; usd_price: string }

type AccountState = {
	is_liquidating: boolean
	collateral_states: [AssetKey, PositionState][]
	debt_states: [AssetKey, PositionState][]
	collateral_value: string
	debt_value: string
	max_borrowable_value: string
	liquidation_threshold: string
}

export type LendPosition = { denom: string; assetKey: AssetKey; amount: string; usd: number; priceUsd: number }

export type LendAccount = {
	/** The sub-account the messages must name (owner_state; 0 for normal users). */
	accountIndex: number
	isLiquidating: boolean
	deposits: LendPosition[]
	debts: LendPosition[]
	collateralUsd: number
	debtUsd: number
	/** max_borrowable_value: Σ deposits × borrowable LTV. */
	borrowLimitUsd: number
	/** Σ deposits × liquidation LTV: debt above it can be liquidated. */
	liquidationThresholdUsd: number
	/** liquidationThreshold / debt (liquidation below 1); null without debt. */
	health: number | null
}

const positions = (rows: [AssetKey, PositionState][]): LendPosition[] =>
	rows
		.filter(([, s]) => BigInt(s.amount) > 0n)
		.map(([key, s]) => ({ denom: denomOf(key), assetKey: key, amount: s.amount, usd: num(s.value) ?? 0, priceUsd: num(s.usd_price) ?? 0 }))

async function loadAccount(owner: string): Promise<LendAccount> {
	const { account_index: accountIndex } = await wasmQuery<{ account_index: number }>(LOAN, { owner_state: { account_owner: owner } })
	const s = await wasmQuery<AccountState>(LOAN, { account_state: { account_owner: owner, account_index: accountIndex } })
	const debtUsd = num(s.debt_value) ?? 0
	const liquidationThresholdUsd = num(s.liquidation_threshold) ?? 0
	return {
		accountIndex,
		isLiquidating: s.is_liquidating,
		deposits: positions(s.collateral_states),
		debts: positions(s.debt_states),
		collateralUsd: num(s.collateral_value) ?? 0,
		debtUsd,
		borrowLimitUsd: num(s.max_borrowable_value) ?? 0,
		liquidationThresholdUsd,
		health: debtUsd > 0 ? liquidationThresholdUsd / debtUsd : null,
	}
}

// ?fresh=1 reloads an address at most every second, so looping it can't turn every request into chain queries.
const FRESH_FLOOR_MS = 1_000

router.get('/account/:address', async (c) => {
	const address = c.req.param('address')
	if (!isAccountAddress(address)) return c.json({ error: 'Not an Injective address (inj1…).' }, 400)
	// ?fresh=1 (after a tx) reloads and also refreshes the cache, so the portfolio sees the new position too.
	const key = `lend:account:${address}`
	if (c.req.query('fresh') && firstIn(FRESH_FLOOR_MS, `lend:fresh:${address}`)) invalidate(key)
	return c.json(await cached(key, 10_000, () => loadAccount(address), 60_000))
})
