// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { allowanceRevokeMsg, cw20RevokeMsg, grantRevokeMsgs } from './approvals-msgs'

const ME = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const OTHER = 'inj1tqgxena4ek4x2lcx5d89t59uj2c5x5y35pfedw'

describe('revoke messages', () => {
	test('a CW20 allowance: decrease_allowance by all of it', () => {
		const msg = cw20RevokeMsg(ME, { kind: 'cw20', token: 'inj1cw20', spender: OTHER, allowance: '123', unlimited: false, spenderIsContract: true, balance: '1' })
		console.log(JSON.stringify(msg.toWeb3Gw()))
		const gw = msg.toWeb3Gw()
		expect(gw).toMatchObject({ '@type': '/injective.wasmx.v1.MsgExecuteContractCompat', sender: ME, contract: 'inj1cw20', funds: '0' })
		expect(JSON.parse(gw.msg)).toEqual({ decrease_allowance: { spender: OTHER, amount: '123' } })
	})

	test('grants: one MsgRevoke per message type', () => {
		const generic = (msg) => ({ granter: ME, grantee: OTHER, authorization: { '@type': '/cosmos.authz.v1beta1.GenericAuthorization', msg } })
		const msgs = grantRevokeMsgs(ME, { grantee: OTHER, own: false, expired: false, grants: [generic('/cosmos.bank.v1beta1.MsgSend'), generic('/cosmos.bank.v1beta1.MsgSend'), generic('/cosmos.gov.v1beta1.MsgVote')] })
		for (const m of msgs) console.log(JSON.stringify(m.toWeb3Gw()))
		expect(msgs.map((m) => m.toWeb3Gw())).toEqual([
			{ '@type': '/cosmos.authz.v1beta1.MsgRevoke', granter: ME, grantee: OTHER, msg_type_url: '/cosmos.bank.v1beta1.MsgSend' },
			{ '@type': '/cosmos.authz.v1beta1.MsgRevoke', granter: ME, grantee: OTHER, msg_type_url: '/cosmos.gov.v1beta1.MsgVote' },
		])
	})

	test('a fee allowance', () => {
		const msg = allowanceRevokeMsg(ME, OTHER)
		console.log(JSON.stringify(msg.toWeb3Gw()))
		expect(msg.toWeb3Gw()).toEqual({ '@type': '/cosmos.feegrant.v1beta1.MsgRevokeAllowance', granter: ME, grantee: OTHER })
	})
})
