// The Cosmos messages that take rights back, for broadcast(): a CW20 allowance (decrease_allowance by all of it), an authz
// grant (MsgRevoke per message type) and a fee allowance (MsgRevokeAllowance). Any number go in one transaction. Pages
// import this module with import() when the user revokes, so they don't load sdk-ts.
import { MsgExecuteContractCompat, MsgRevoke, MsgRevokeAllowance, type Msgs } from '@injectivelabs/sdk-ts'
import { msgTypeOf, type GrantGroup } from './grants'
import type { Approval } from './types'

export const cw20RevokeMsg = (owner: string, a: Approval) =>
	MsgExecuteContractCompat.fromJSON({ sender: owner, contractAddress: a.token, msg: { decrease_allowance: { spender: a.spender, amount: a.allowance } } })

/** One MsgRevoke per message type the grantee holds (two grants of one type are one grant on chain). */
export function grantRevokeMsgs(granter: string, group: GrantGroup): Msgs[] {
	const types = new Set(group.grants.map((g) => msgTypeOf(g.authorization)).filter((t): t is string => !!t))
	return [...types].map((messageType) => MsgRevoke.fromJSON({ granter, grantee: group.grantee, messageType }))
}

export const allowanceRevokeMsg = (granter: string, grantee: string) => MsgRevokeAllowance.fromJSON({ granter, grantee })
