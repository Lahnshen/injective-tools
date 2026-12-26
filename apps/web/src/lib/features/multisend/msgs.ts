// The multisend transactions, built as sdk-ts messages for broadcast(). Loaded with import() when the user sends, so the
// page itself doesn't load sdk-ts. Amounts are base units.
import { MsgExecuteContractCompat, MsgMultiSend, type Msgs } from '@injectivelabs/sdk-ts'
import { payments } from './plan'

export type Payment = { address: string; denom: string; amount: bigint }

/** An address's rows as one payment per token. */
const addedUp = (rows: Payment[]): Payment[] => payments(rows).map((same) => ({ ...same[0]!, amount: same.reduce((sum, r) => sum + r.amount, 0n) }))

/**
 * One bank MsgMultiSend paying every row from `sender` (any mix of bank denoms: inj, peggy, ibc, factory, erc20:…). The
 * chain allows one input, which must equal the outputs' sum per denom.
 */
export function multiSendMsg(sender: string, rows: Payment[]): Msgs {
	const paid = addedUp(rows)
	const totals = new Map<string, bigint>()
	for (const p of paid) totals.set(p.denom, (totals.get(p.denom) ?? 0n) + p.amount)
	// In byte order, or the chain refuses them ("invalid coins"): localeCompare would put …/abc before …/Zed.
	const coins = [...totals].map(([denom, amount]) => ({ denom, amount: amount.toString() })).sort((a, b) => (a.denom < b.denom ? -1 : 1))
	return MsgMultiSend.fromJSON({
		inputs: [{ address: sender, coins }],
		outputs: paid.map((p) => ({ address: p.address, coins: [{ denom: p.denom, amount: p.amount.toString() }] })),
	})
}

/** A CW20 transfer per payment ('cw20:<contract>' denoms): CW20 tokens can't go through the bank module. */
export const cw20TransferMsgs = (sender: string, rows: Payment[]): Msgs[] =>
	addedUp(rows).map((p) =>
		MsgExecuteContractCompat.fromJSON({
			sender,
			contractAddress: p.denom.replace(/^cw20:/, ''),
			msg: { transfer: { recipient: p.address, amount: p.amount.toString() } },
		}),
	)
