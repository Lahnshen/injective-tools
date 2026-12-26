// The Community BuyBack claim, built as sdk-ts messages for broadcast(). Kept apart from contract.ts so the page loads
// sdk-ts only when the user claims: import this module with import() in the action.
import { MsgExecuteContractCompat, type Msgs } from '@injectivelabs/sdk-ts'
import { CONTRACT, MAX_CLAIMS_PER_TX } from './contract'

/** One claim per contract round id (distinct, at most MAX_CLAIMS_PER_TX), for a single tx. */
export const claimMsgs = (sender: string, roundIds: number[]): Msgs[] =>
	[...new Set(roundIds)].slice(0, MAX_CLAIMS_PER_TX).map((roundId) =>
		MsgExecuteContractCompat.fromJSON({ sender, contractAddress: CONTRACT, exec: { action: 'claim', msg: { round_id: roundId } } }),
	)
