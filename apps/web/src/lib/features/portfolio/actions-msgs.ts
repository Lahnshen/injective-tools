// The portfolio's token transactions (docs/research/injective-tokens.md §1 and §3), built as sdk-ts messages for
// broadcast(). Kept apart from actions.ts so the portfolio loads sdk-ts only when the user sends a tx: import this module
// with import() in the action.
import { MsgExecuteContractCompat, MsgSend, type Msgs } from '@injectivelabs/sdk-ts'
import { INJ_DENOM } from '$lib/injective/config'
import { CW20_ADAPTER, REGISTER_FEE, cw20OfToken } from './actions'

const inj = (amount: bigint) => ({ denom: INJ_DENOM, amount: amount.toString() })

/** Sends `amount` of a token: MsgSend for bank denoms, CW20 transfer for 'cw20:<addr>' tokens. */
export function sendMsg(sender: string, recipient: string, denom: string, amount: bigint): Msgs {
	const cw20 = cw20OfToken(denom)
	if (cw20) return MsgExecuteContractCompat.fromJSON({ sender, contractAddress: cw20, msg: { transfer: { recipient, amount: amount.toString() } } })
	return MsgSend.fromJSON({ srcInjectiveAddress: sender, dstInjectiveAddress: recipient, amount: { denom, amount: amount.toString() } })
}

/**
 * CW20 → its adapter bank denom (1:1): a CW20 `send` to the adapter, which mints the bank coin to the sender. When the
 * CW20 isn't registered yet, register_cw20_contract (with exactly REGISTER_FEE) goes first in the same tx: the adapter
 * no longer registers on receive.
 */
export function cw20ToBankMsgs(sender: string, cw20: string, amount: bigint, register: boolean): Msgs[] {
	const send = MsgExecuteContractCompat.fromJSON({
		sender,
		contractAddress: cw20,
		// The adapter ignores the hook message; "e30=" is base64 of {}.
		msg: { send: { contract: CW20_ADAPTER, amount: amount.toString(), msg: 'e30=' } },
	})
	if (!register) return [send]
	const registration = MsgExecuteContractCompat.fromJSON({
		sender,
		contractAddress: CW20_ADAPTER,
		msg: { register_cw20_contract: { addr: cw20 } },
		funds: inj(REGISTER_FEE),
	})
	return [registration, send]
}

/** Adapter bank denom → the CW20 (1:1): the adapter burns the coin and transfers the CW20 to the sender. */
export const bankToCw20Msg = (sender: string, denom: string, amount: bigint): Msgs =>
	MsgExecuteContractCompat.fromJSON({
		sender,
		contractAddress: CW20_ADAPTER,
		msg: { redeem_and_transfer: { recipient: sender } },
		funds: { denom, amount: amount.toString() },
	})
