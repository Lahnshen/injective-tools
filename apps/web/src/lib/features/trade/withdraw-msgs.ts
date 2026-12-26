import { MsgWithdraw, type Msgs } from '@injectivelabs/sdk-ts'
import type { Holding } from '$lib/portfolio/types'

/** At most this many in one transaction: each uses about 290k gas, and one transaction may hold 75M. */
const MOST = 100

/** Takes these holdings out of the trading accounts that hold them (Holding.heldIn), into the account's own wallet. */
export function withdrawMsgs(address: string, holdings: Holding[]): Msgs[] {
	return holdings
		.flatMap(({ denom, heldIn }) => (denom && heldIn ? heldIn.map(({ subaccountId, amount }) => MsgWithdraw.fromJSON({ injectiveAddress: address, subaccountId, amount: { denom, amount } })) : []))
		.slice(0, MOST)
}
