// Hydro Protocol liquid staking on Injective mainnet: hINJ and yINJ. Contracts and queries of docs/research/hydro.md §1
// (read it before changing anything here); its exact messages are in hydro-msgs.ts.
import { lcd, wasmQuery } from '$lib/injective/rpc'

export const HYDRO = {
	/** hINJ LSD: unstake (undelegate), batches, withdraw. */
	lsdMain: 'inj1cq3rfmdf3y498fchl237wgjarqs99tjf433phw',
	/** hINJ LSD proxy: the stake entry point. */
	lsdProxy: 'inj1uezlz9qmyznzcqps8zht6tswuh9nq2lhje96l9',
	/** hINJ staking rewards (INJ or HDRO), the reward type, the 15% fee. */
	rewardStaking: 'inj1uq9spcnum8z2lz54tzrsx99e4hdywsqxvxwa4a',
	/** The hINJ CW20 token. */
	hinj: 'inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc',
	/** yINJ yield-bearing LSD. */
	yinj: 'inj14uqj744gah8hmdzjgkkcj6cs9knqtys0hm32pu',
	/** Core ONE: the validator both LSDs stake with (docs/research/hydro.md §0). */
	validator: 'injvaloper1yljq5pdnx84kkg30jfmz6ddu4eyp7twyp4z40f',
} as const

/** hINJ as the app names it (CW20). Lending, the LSD and its unstake all use this form. */
export const HINJ_DENOM = `cw20:${HYDRO.hinj}`
/** hINJ wrapped into a bank denom by Injective's CW20 adapter (the LSD doesn't take it). */
export const HINJ_BANK_DENOM = `factory/inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk/${HYDRO.hinj}`
export const YINJ_DENOM = 'factory/inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw/yINJ'
export const HDRO_DENOM = 'factory/inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw/hdro'
/** hINJ and yINJ have 18 decimals, like INJ. */
export const LST_DECIMALS = 18

export type Product = 'hinj' | 'yinj'
/** "native" = rewards in INJ, "token" = rewards in HDRO. */
export type RewardType = 'native' | 'token'

const DAY_MS = 86_400_000
/** A batch runs about 3 days after it opens (yINJ's BATCH_PERIOD; hINJ batches follow it), then unbonds 21 days. */
const BATCH_PERIOD_MS = 3 * DAY_MS
const UNBONDING_MS = 21 * DAY_MS

// --- Queries -------------------------------------------------------------------------------------------------------

type Batch = { id: number; created_nano_seconds: number; amount: string; unlock_nano_seconds: number | null; executed: boolean }

export type LsdState = {
	/** INJ staked by the contract (base units). */
	totalBonded: bigint
	/** hINJ minted, or yINJ shares (base units). */
	totalSupply: bigint
	/**
	 * yINJ only: the INJ its next stake or unstake adds to totalBonded before pricing it (the contract's run_compound
	 * claims the pending rewards and restakes them less the fee); 0 for hINJ.
	 */
	compound: bigint
	currentBatchId: number
	/** When the current (open) batch was created, ms. */
	currentBatchCreatedAt: number
	/** Share of staking rewards taken as a fee (0.15). */
	feeRate: number
}

/** hINJ: total staked, supply, the open batch and the reward fee. */
export async function hinjState(): Promise<LsdState> {
	const [state, rewardConfig] = await Promise.all([
		wasmQuery<{ total_bonded: string; total_minted: string; current_batch_id: number }>(HYDRO.lsdMain, { state: {} }),
		wasmQuery<{ fee_rate: string }>(HYDRO.rewardStaking, { config: {} }),
	])
	const batch = await wasmQuery<Batch>(HYDRO.lsdMain, { batch: { batch_id: state.current_batch_id } })
	return {
		totalBonded: BigInt(state.total_bonded),
		totalSupply: BigInt(state.total_minted),
		compound: 0n,
		currentBatchId: state.current_batch_id,
		currentBatchCreatedAt: nanosToMs(batch.created_nano_seconds),
		feeRate: Number(rewardConfig.fee_rate),
	}
}

type Coin = { denom: string; amount: string }

/** yINJ: total staked, share supply, the rewards its next action compounds, the open batch and the fee. */
export async function yinjState(): Promise<LsdState> {
	const [state, config, rewards] = await Promise.all([
		wasmQuery<{ total_bonded: string; total_share: string; current_batch_id: number }>(HYDRO.yinj, { state: {} }),
		wasmQuery<{ fee_rate: string }>(HYDRO.yinj, { config: {} }),
		lcd<{ rewards: { reward: Coin[] }[] | null }>(`/cosmos/distribution/v1beta1/delegators/${HYDRO.yinj}/rewards`),
	])
	const batch = await wasmQuery<Batch>(HYDRO.yinj, { batch: { batch_id: state.current_batch_id } })
	return {
		totalBonded: BigInt(state.total_bonded),
		totalSupply: BigInt(state.total_share),
		compound: compoundAmount(rewards.rewards ?? [], config.fee_rate),
		currentBatchId: state.current_batch_id,
		currentBatchCreatedAt: nanosToMs(batch.created_nano_seconds),
		feeRate: Number(config.fee_rate),
	}
}

/** Batch times are nanoseconds (past 2^53, so JSON already rounded them): milliseconds are plenty. */
const nanosToMs = (nanos: number) => Math.floor(nanos / 1e6)

/**
 * When an unstake made now should unlock: the open batch runs ~3 days after it opened (or now, if it's late), then the
 * chain's 21-day unbonding. Hydro's app falls back to created + 24 days.
 */
export const unlockEstimate = (state: LsdState, now = Date.now()) => Math.max(state.currentBatchCreatedAt + BATCH_PERIOD_MS, now) + UNBONDING_MS

const FEE_SCALE = 10n ** 18n

/**
 * What yINJ's run_compound restakes: each validator's reward as withdrawn (whole base units), less the fee rounded down
 * (fee = floor(reward × fee_rate); restaked = reward − fee).
 */
export function compoundAmount(rewards: { reward: Coin[] }[], feeRate: string): bigint {
	const reward = rewards.reduce((sum, r) => sum + BigInt(r.reward.find((c) => c.denom === 'inj')?.amount.split('.')[0] || '0'), 0n)
	const [whole = '0', frac = ''] = feeRate.split('.')
	const fee = BigInt(whole) * FEE_SCALE + BigInt((frac + '0'.repeat(18)).slice(0, 18))
	return reward - (reward * fee) / FEE_SCALE
}

/** INJ for `shares` yINJ at the rate the contract will use (after its compound; rounded down, like the contract). */
export function yinjToInj(shares: bigint, state: LsdState) {
	return state.totalSupply > 0n ? (shares * (state.totalBonded + state.compound)) / state.totalSupply : shares
}
/** yINJ for `amount` INJ at the rate the contract will use (rounded down). */
export function injToYinj(amount: bigint, state: LsdState) {
	const bonded = state.totalBonded + state.compound
	return bonded > 0n ? (amount * state.totalSupply) / bonded : amount
}

export type Withdrawal = {
	product: Product
	batchId: number
	/** INJ owed (base units). */
	amount: bigint
	/** Unlock time (ms) once the batch has run; for an open batch, the estimate. */
	unlockAt: number
	/** The batch has run (unlockAt is the chain's, not an estimate). */
	executed: boolean
	/** Claimable now. */
	ready: boolean
}

/** An address's unstakes waiting to unbond or to be claimed, for one product, soonest first. */
export async function withdrawals(product: Product, address: string, now = Date.now()): Promise<Withdrawal[]> {
	const contract = product === 'hinj' ? HYDRO.lsdMain : HYDRO.yinj
	const rows =
		product === 'hinj'
			? (await wasmQuery<{ undelegations: { batch_id: number; amount: string }[] }>(contract, { user_state: { address, limit: 30 } })).undelegations
			: await wasmQuery<{ batch_id: number; amount: string }[]>(contract, { user_undelegations: { address, limit: 30 } })
	const list = await Promise.all(
		rows.map(async (row): Promise<Withdrawal> => {
			const batch = await wasmQuery<Batch>(contract, { batch: { batch_id: row.batch_id } })
			const unlock = batch.unlock_nano_seconds === null ? undefined : nanosToMs(batch.unlock_nano_seconds)
			return {
				product,
				batchId: row.batch_id,
				amount: BigInt(row.amount),
				unlockAt: unlock ?? Math.max(nanosToMs(batch.created_nano_seconds) + BATCH_PERIOD_MS, now) + UNBONDING_MS,
				executed: batch.executed,
				// The contract's own test: executed && unlock < block time.
				ready: batch.executed && unlock !== undefined && unlock < now,
			}
		}),
	)
	return list.sort((a, b) => a.unlockAt - b.unlockAt)
}

export type HinjRewards = {
	rewardType: RewardType
	/** hINJ the reward contract counts for this address. */
	bonded: bigint
	/**
	 * pending_reward + pending_additional_reward, as Hydro's app adds and shows them: an 18-decimal amount of INJ
	 * (native) or of HDRO (token).
	 */
	pending: bigint
}

export async function hinjRewards(address: string): Promise<HinjRewards> {
	const s = await wasmQuery<{ reward_type: RewardType; bonded_amount: string; pending_reward: string; pending_additional_reward: string }>(HYDRO.rewardStaking, {
		user_state: { address },
	})
	return { rewardType: s.reward_type, bonded: BigInt(s.bonded_amount), pending: BigInt(s.pending_reward) + BigInt(s.pending_additional_reward) }
}

/** Pending HDRO rewards (18-decimal, see HinjRewards) in HDRO base units (6 decimals). */
export const hdroBaseUnits = (pending18: bigint) => pending18 / 10n ** 12n

/** A CW20 balance (base units). */
export async function cw20Balance(contract: string, address: string): Promise<bigint> {
	const { balance } = await wasmQuery<{ balance: string }>(contract, { balance: { address } })
	return BigInt(balance)
}

/** One bank balance (base units). */
export async function bankBalance(address: string, denom: string): Promise<bigint> {
	const { balance } = await lcd<{ balance?: { amount: string } }>(`/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=${encodeURIComponent(denom)}`)
	return BigInt(balance?.amount ?? '0')
}

/**
 * The INJ a year one hINJ (rewards in INJ) or one yINJ (its rate's growth) earns, as a fraction: the network's delegator
 * APR after the validator's commission and Hydro's fee. hINJ's rewards come from the INJ the LSD has bonded but are
 * shared by every hINJ minted, so its APR scales by bonded / minted. Hydro's own API quoted 7.30% on 2026-12-24 while
 * the test account's hINJ rewards and yINJ's reward_distributions both came to ~6.2%, as this does.
 */
export function lsdApr(product: Product, networkApr: number, commission: number, state: LsdState): number {
	const apr = networkApr * (1 - commission) * (1 - state.feeRate)
	return product === 'hinj' && state.totalSupply > 0n ? apr * (Number(state.totalBonded) / Number(state.totalSupply)) : apr
}
