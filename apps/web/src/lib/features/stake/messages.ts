// The staking transactions, built as sdk-ts messages for broadcast(). Amounts are INJ base units. Components import this
// module with import() when the user sends a tx, so the page itself doesn't load sdk-ts.
import { MsgBeginRedelegate, MsgDelegate, MsgUndelegate, MsgWithdrawDelegatorReward, type Msgs } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import type { Delegation } from './types'

const inj = (amount: bigint) => ({ denom: INJ_DENOM, amount: amount.toString() })

export const delegateMsg = (delegator: string, validator: string, amount: bigint) =>
	MsgDelegate.fromJSON({ injectiveAddress: delegator, validatorAddress: validator, amount: inj(amount) })

export const undelegateMsg = (delegator: string, validator: string, amount: bigint) =>
	MsgUndelegate.fromJSON({ injectiveAddress: delegator, validatorAddress: validator, amount: inj(amount) })

export const redelegateMsg = (delegator: string, from: string, to: string, amount: bigint) =>
	MsgBeginRedelegate.fromJSON({ injectiveAddress: delegator, srcValidatorAddress: from, dstValidatorAddress: to, amount: inj(amount) })

/** One withdraw per validator with claimable rewards, for a single tx. */
export const claimMsgs = (delegator: string, delegations: Delegation[]): Msgs[] =>
	delegations.filter((d) => d.rewards > 0n).map((d) => MsgWithdrawDelegatorReward.fromJSON({ delegatorAddress: delegator, validatorAddress: d.validator }))
