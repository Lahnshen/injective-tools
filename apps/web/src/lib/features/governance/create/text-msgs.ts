// The text proposal's message, built with sdk-ts for broadcast(). TextProposalForm imports this module with import() when
// the user submits, so the page itself doesn't load sdk-ts.
// It is what Injective Hub sends: a v1beta1 MsgSubmitProposal whose content is a TextProposal (the chain wraps it in a
// gov v1 proposal with one MsgExecLegacyContent).
import { MsgSubmitTextProposal } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'

/** A text proposal from `proposer` with an initial deposit of `deposit` INJ base units. */
export const textProposalMsg = (proposer: string, title: string, description: string, deposit: bigint) =>
	MsgSubmitTextProposal.fromJSON({ title, description, proposer, deposit: { denom: INJ_DENOM, amount: deposit.toString() } })
