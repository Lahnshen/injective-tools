// The governance transactions (gov v1), built as sdk-ts messages for broadcast(). Components import this module with
// import() when the user sends a tx, so the proposal page itself doesn't load sdk-ts.
import { MsgGovDeposit, MsgVote, VoteOptionMap } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import type { VoteOption } from './types'

const OPTION: Record<VoteOption, (typeof VoteOptionMap)[keyof typeof VoteOptionMap]> = {
	yes: VoteOptionMap.YES,
	abstain: VoteOptionMap.ABSTAIN,
	no: VoteOptionMap.NO,
	veto: VoteOptionMap.NO_WITH_VETO,
}

/** '/cosmos.gov.v1.MsgVote': one option with all of the voter's power. Voting again replaces the vote. */
export const voteMsg = (voter: string, proposalId: number, option: VoteOption) =>
	MsgVote.fromJSON({ proposalId, vote: OPTION[option], voter, metadata: '' })

/** '/cosmos.gov.v1.MsgDeposit' of `amount` INJ (base units). */
export const depositMsg = (depositor: string, proposalId: number, amount: bigint) =>
	MsgGovDeposit.fromJSON({ proposalId, amount: { denom: INJ_DENOM, amount: amount.toString() }, depositor })
