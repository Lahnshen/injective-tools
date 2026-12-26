// The Community BuyBack commit, built as an sdk-ts message for broadcast(). Kept apart from contract.ts so the page loads
// sdk-ts only when the user commits: import this module with import() in the action.
import { MsgExecuteContractCompat, type Msgs } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import { CONTRACT } from './contract'

/** join_pool with the one-time ticket from Injective's BuyBack service, sending `amount` INJ (base units, whole INJ). */
export const joinMsg = (sender: string, txId: string, amount: bigint): Msgs =>
	MsgExecuteContractCompat.fromJSON({
		sender,
		contractAddress: CONTRACT,
		exec: { action: 'join_pool', msg: { tx_id: txId } },
		funds: [{ denom: INJ_DENOM, amount: amount.toString() }],
	})
