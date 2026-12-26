// The Hydro liquid staking transactions (docs/research/hydro.md §1a, §1c), built as sdk-ts messages for broadcast().
// Kept apart from hydro.ts's queries so pages load sdk-ts only when the user sends a tx: import this module with
// import() in the action.
import { MsgExecuteContractCompat } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import { HYDRO, YINJ_DENOM, type RewardType, type Withdrawal } from './hydro'

const execute = (sender: string, contract: string, msg: Record<string, unknown>, funds?: { denom: string; amount: string }) =>
	MsgExecuteContractCompat.fromJSON({ sender, contractAddress: contract, msg, ...(funds ? { funds: [funds] } : {}) })

/** Stake INJ for hINJ (1:1). With a `rewardType`, sets it too, in the same tx: it's for all the hINJ the account has. */
export const hinjStakeMsgs = (sender: string, amount: bigint, rewardType?: RewardType) => [
	execute(sender, HYDRO.lsdProxy, { delegate: {} }, { denom: INJ_DENOM, amount: amount.toString() }),
	...(rewardType ? setRewardTypeMsgs(sender, rewardType) : []),
]

/** Unstake hINJ: allow the LSD to take it, then undelegate (joins the open batch). */
export const hinjUnstakeMsgs = (sender: string, amount: bigint) => [
	execute(sender, HYDRO.hinj, { increase_allowance: { spender: HYDRO.lsdMain, amount: amount.toString() } }),
	execute(sender, HYDRO.lsdMain, { undelegate: { amount: amount.toString() } }),
]

/** Stake INJ for yINJ at the current rate. */
export const yinjStakeMsgs = (sender: string, amount: bigint) => [execute(sender, HYDRO.yinj, { stake: {} }, { denom: INJ_DENOM, amount: amount.toString() })]

/** Unstake yINJ (joins the open batch; the INJ owed is fixed at today's rate). */
export const yinjUnstakeMsgs = (sender: string, shares: bigint) => [execute(sender, HYDRO.yinj, { unstake: {} }, { denom: YINJ_DENOM, amount: shares.toString() })]

/** Claim unbonded INJ: one withdraw per ready batch. */
export const withdrawMsgs = (sender: string, items: Pick<Withdrawal, 'product' | 'batchId'>[]) =>
	items.map((w) => execute(sender, w.product === 'hinj' ? HYDRO.lsdMain : HYDRO.yinj, { withdraw: { batch_id: w.batchId } }))

/** Claim hINJ staking rewards. */
export const claimRewardsMsgs = (sender: string) => [execute(sender, HYDRO.rewardStaking, { claim: {} })]

/** Switch the hINJ reward type. */
export const setRewardTypeMsgs = (sender: string, rewardType: RewardType) => [execute(sender, HYDRO.rewardStaking, { update_user_reward_type: { reward_type: rewardType } })]
