// The Stake page's data: network figures and validators from the app's API (cached there), and the connected account's
// position from the LCD. Kept at module level so coming back to the page shows the last data at once.
import { apiGet } from '$lib/api'
import { fmtPct } from '$lib/format'
import { afterTx } from '$lib/poll'
import { wallet } from '$lib/wallet/wallet.svelte'
import { loadStakeAccount } from './account'
import { injNumber, medianCommission, netApr } from './math'
import type { StakeAccount, StakeOverview, Validator } from './types'

export const stake = $state({
	overview: undefined as StakeOverview | undefined,
	/** The active set, by voting power (largest first). */
	validators: [] as Validator[],
	marketLoading: false,
	marketError: '',
	account: undefined as StakeAccount | undefined,
	/** When `account` was read (ms): live rewards count on from there. */
	accountAt: 0,
	accountLoading: false,
	accountError: '',
})

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

// The API caches these for 10 minutes; asking more often than this brings nothing new.
const MARKET_TTL = 5 * 60_000
let marketAt = 0

/** Loads the network figures and validators (skipped while recent, unless forced). */
export async function loadMarket(force = false): Promise<void> {
	if (stake.marketLoading || (!force && stake.overview && Date.now() - marketAt < MARKET_TTL)) return
	stake.marketLoading = true
	try {
		const [overview, validators] = await Promise.all([apiGet<StakeOverview>('/stake/overview'), apiGet<Validator[]>('/stake/validators')])
		stake.overview = overview
		stake.validators = validators
		stake.marketError = ''
		marketAt = Date.now()
	} catch (err) {
		stake.marketError = message(err)
	} finally {
		stake.marketLoading = false
	}
}

// Only the latest request may write: a slow answer for a previous account must not replace the current one.
let latest = 0

/** Loads an account's staking position; clears it for undefined (disconnected). */
export async function loadAccount(address: string | undefined): Promise<void> {
	const id = ++latest
	if (stake.account && stake.account.address !== address) stake.account = undefined
	stake.accountError = ''
	if (!address) {
		stake.accountLoading = false
		return
	}
	stake.accountLoading = true
	try {
		const account = await loadStakeAccount(address)
		if (id === latest) {
			stake.account = account
			stake.accountAt = Date.now()
		}
	} catch (err) {
		if (id === latest) stake.accountError = message(err)
	} finally {
		if (id === latest) stake.accountLoading = false
	}
}

/** Reloads the connected account's position. */
export const refreshAccount = () => loadAccount(wallet.injectiveAddress)
/** The same, after a transaction of its own. */
export const accountChanged = () => void afterTx(refreshAccount)

/** A validator by operator address: its active-set entry (with APR), else the account's copy. */
export const validatorOf = (address: string): Validator | undefined =>
	stake.validators.find((v) => v.operatorAddress === address) ?? stake.account?.validators[address]

/** Tooltip for an APR shown with "≈": the API couldn't measure the real block time, so it used the chain's nominal one. */
export const NOMINAL_APR_HINT = "Estimated from the chain's nominal block time."

/** An APR derived from the network APR, with "≈" in front while that APR is only the nominal estimate. */
export const fmtApr = (apr: number | undefined, digits?: number) => (stake.overview?.nominal && Number.isFinite(apr) ? '≈' : '') + fmtPct(apr, digits)

/** The APR with a typical validator: the network's, after the active set's median commission. Undefined while loading. */
export const typicalApr = () => (stake.overview && stake.validators.length ? netApr(stake.overview.apr, medianCommission(stake.validators)) : undefined)

/** There's stake or rewards of this account's to show. */
export const hasPosition = () => !!stake.account && (stake.account.totalStaked > 0n || stake.account.totalRewards > 0n)

/** The account's delegations in INJ, each with its validator's APR (0 where it earns nothing), for what they earn. */
export const myStakes = () => (stake.account?.delegations ?? []).map((d) => ({ validator: d.validator, amount: injNumber(d.amount), apr: validatorOf(d.validator)?.apr ?? 0 }))
