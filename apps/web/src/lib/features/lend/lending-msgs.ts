// The Hydro Lending transactions (docs/research/hydro.md §2b), built as sdk-ts messages for broadcast(). Kept apart from
// lending.ts so the Lend page loads sdk-ts only when the user sends a tx: import this module with import() in the action.
import { MsgExecuteContractCompat } from '@injectivelabs/sdk-ts'
import { LOAN, isCw20, type AssetKey } from './lending'

const base64Json = (value: unknown) => btoa(JSON.stringify(value))

const execute = (sender: string, contract: string, msg: Record<string, unknown>, funds?: { denom: string; amount: string }) =>
	MsgExecuteContractCompat.fromJSON({ sender, contractAddress: contract, msg, ...(funds ? { funds: [funds] } : {}) })

/** Native assets go to the loan with funds; CW20 assets (hINJ, fhINJ) are sent to it with the hook message. */
function payIn(sender: string, key: AssetKey, amount: bigint, hook: Record<string, unknown>) {
	if (isCw20(key)) return execute(sender, key.cw20, { send: { contract: LOAN, amount: amount.toString(), msg: base64Json(hook) } })
	return execute(sender, LOAN, hook, { denom: key.native, amount: amount.toString() })
}

/** Supply (every deposit is collateral). */
export const supplyMsgs = (sender: string, accountIndex: number, key: AssetKey, amount: bigint) => [payIn(sender, key, amount, { deposit: { account_index: accountIndex } })]

/** Withdraw `amount`, or everything (amount left out, as Hydro's app does for Max) when undefined. */
export const withdrawMsgs = (sender: string, accountIndex: number, key: AssetKey, amount: bigint | undefined) => [
	execute(sender, LOAN, { withdraw: { account_index: accountIndex, denom: key, ...(amount === undefined ? {} : { amount: amount.toString() }) } }),
]

export const borrowMsgs = (sender: string, accountIndex: number, key: AssetKey, amount: bigint) => [
	execute(sender, LOAN, { borrow: { account_index: accountIndex, denom: key, amount: amount.toString() } }),
]

export const repayMsgs = (sender: string, accountIndex: number, key: AssetKey, amount: bigint) => [payIn(sender, key, amount, { repay: { account_index: accountIndex } })]
