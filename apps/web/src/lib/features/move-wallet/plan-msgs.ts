// The messages of a planned Cosmos transaction, built with sdk-ts for broadcast(). Kept apart from plan.ts so the page loads
// sdk-ts only when the move is checked: import this module with import().
import { MsgSend, type Msgs } from '@injectivelabs/sdk-ts'
import { cw721TransferMsg } from '$lib/features/nfts/transfer-msgs'
import { sendMsg } from '$lib/features/portfolio/actions-msgs'
import { INJ_DENOM } from '$lib/injective/config'
import { sortCoins, type CosmosTx } from './plan'

/**
 * The contract messages first, then one MsgSend with every coin (INJ among them, `inj` base units of it when the
 * transaction carries INJ), sorted by denom.
 */
export function cosmosMsgs(tx: CosmosTx, from: string, to: string, inj: bigint): Msgs[] {
	const msgs: Msgs[] = [
		...tx.cw20.map((c) => sendMsg(from, to, c.denom, c.amount)),
		...tx.nfts.map((n) => cw721TransferMsg(from, n.collection, to, n.tokenId)),
	]
	const coins = sortCoins([...tx.coins, ...(tx.inj && inj > 0n ? [{ denom: INJ_DENOM, amount: inj }] : [])])
	if (coins.length)
		msgs.push(MsgSend.fromJSON({ srcInjectiveAddress: from, dstInjectiveAddress: to, amount: coins.map((c) => ({ denom: c.denom, amount: c.amount.toString() })) }))
	return msgs
}
