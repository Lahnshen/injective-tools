// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { exposed, totalAtRisk, byRisk } from './exposure'
import { allowanceFacts, groupGrants, msgTypeOf, ownGrantees } from './grants'
import { approvalRisk, authorizationRisk, grantRisk } from './risk'
import { decrease, lockdown, operatorRevoke, zeroApprove } from './revoke-calls'

const NOW = Date.parse('2026-12-25T00:00:00Z')
const RFQ = 'inj12stwq95jet57edcu4a65r48r46s9rzrs938n8k'
const USDC = 'erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
const approval = (over = {}) => ({
	kind: 'erc20',
	token: '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a',
	denom: USDC,
	spender: '0x1111111111111111111111111111111111111111',
	spenderIsContract: true,
	allowance: '1000000',
	unlimited: false,
	balance: '5000000',
	...over,
})
// $1 per whole USDC (6 decimals); no price for anything else.
const price = (denom, raw) => (denom === USDC ? Number(raw) / 1e6 : undefined)

describe('exposure', () => {
	test('min(balance, allowance); none when expired or for NFTs', () => {
		expect(exposed(approval())).toBe(1_000_000n)
		expect(exposed(approval({ allowance: '9'.repeat(30) }))).toBe(5_000_000n)
		expect(exposed(approval({ expiresAt: NOW - 1 }), NOW)).toBe(0n)
		expect(exposed(approval({ kind: 'operator', allowance: '1' }))).toBe(0n)
	})

	test('one token approved to three spenders counts once, at its largest', () => {
		const list = [approval(), approval({ spender: '0x2', allowance: '3000000' }), approval({ spender: '0x3', unlimited: true, allowance: '9'.repeat(40) })]
		expect(totalAtRisk(list, price, NOW)).toEqual({ usd: 5, unpriced: 0 })
	})

	test('tokens without a price are counted apart', () => {
		const list = [approval(), approval({ denom: 'erc20:0xabc', token: '0xabc' })]
		expect(totalAtRisk(list, price, NOW)).toEqual({ usd: 1, unpriced: 1 })
	})

	test('most at risk first, expired last', () => {
		const a = approval({ spender: '0xa', allowance: '1' })
		const b = approval({ spender: '0xb', allowance: '4000000' })
		const c = approval({ spender: '0xc', allowance: '9'.repeat(20), expiresAt: NOW - 5 })
		expect(byRisk([c, a, b], price, NOW).map((x) => x.spender)).toEqual(['0xb', '0xa', '0xc'])
	})
})

describe('approvalRisk', () => {
	test('a personal wallet is high', () => {
		expect(approvalRisk(approval({ spenderIsContract: false }), NOW).level).toBe('high')
	})
	test('unlimited to a contract nobody named is medium; to a known app, low', () => {
		expect(approvalRisk(approval({ unlimited: true }), NOW)).toEqual({ level: 'medium', why: 'Unlimited, to a contract nobody has named' })
		expect(approvalRisk(approval({ unlimited: true, spenderName: 'Choice’s router' }), NOW)).toEqual({ level: 'low', why: 'Unlimited, to Choice’s router' })
	})
	test('limited is low; nothing held is low whatever it is; expired is low', () => {
		expect(approvalRisk(approval(), NOW).level).toBe('low')
		expect(approvalRisk(approval({ balance: '0', spenderIsContract: false }), NOW).level).toBe('low')
		expect(approvalRisk(approval({ spenderIsContract: false, expiresAt: NOW - 1 }), NOW)).toEqual({ level: 'low', why: 'Expired' })
	})
	test('a whole collection to an unnamed contract is medium', () => {
		expect(approvalRisk(approval({ kind: 'operator', allowance: '1', balance: '3', denom: undefined }), NOW).level).toBe('medium')
	})
})

const generic = (msg) => ({ '@type': '/cosmos.authz.v1beta1.GenericAuthorization', msg })
const grant = (grantee, authorization, expiration = '2027-01-01T00:00:00Z') => ({ granter: 'inj1me', grantee, authorization, expiration })

describe('grants', () => {
	test('several grants to one grantee are one row, with the soonest expiry', () => {
		const groups = groupGrants(
			[grant('inj1a', generic('/cosmos.bank.v1beta1.MsgSend')), grant('inj1b', generic('/cosmos.gov.v1beta1.MsgVote')), grant('inj1a', generic('/injective.exchange.v2.MsgBatchUpdateOrders'), '2026-12-30T00:00:00Z')],
			NOW,
		)
		expect(groups.map((g) => [g.grantee, g.grants.length])).toEqual([['inj1a', 2], ['inj1b', 1]])
		expect(groups[0].expiresAt).toBe(Date.parse('2026-12-30T00:00:00Z'))
	})

	test('one grant that never expires: the row never expires; all expired: expired', () => {
		const [never] = groupGrants([grant('inj1a', generic('x'), null), grant('inj1a', generic('y'))], NOW)
		expect(never.expiresAt).toBeUndefined()
		const [old] = groupGrants([grant('inj1a', generic('x'), '2020-01-01T00:00:00Z')], NOW)
		expect(old.expired).toBe(true)
	})

	test('this app’s one-click trading: the RFQ contract and its session keys', () => {
		const session = {
			'@type': '/cosmwasm.wasm.v1.ContractExecutionAuthorization',
			grants: [{ contract: RFQ, filter: { '@type': '/cosmwasm.wasm.v1.AcceptedMessageKeysFilter', keys: ['accept_quote'] } }],
		}
		const groups = groupGrants([grant(RFQ, generic('/cosmos.bank.v1beta1.MsgSend')), grant('inj1session', session), grant('inj1other', session), grant('inj1other', generic('/cosmos.bank.v1beta1.MsgSend'))], NOW)
		expect(groups.map((g) => g.own)).toEqual([true, true, false])
		expect([...ownGrantees(groups)]).toEqual([RFQ, 'inj1session'])
		expect(grantRisk(groups[0], NOW).level).toBe('low')
		expect(grantRisk(groups[2], NOW)).toEqual({ level: 'high', why: 'May send any of your tokens, without a limit' })
	})

	test('grant risks', () => {
		expect(authorizationRisk(generic('/cosmos.bank.v1beta1.MsgSend')).level).toBe('high')
		expect(authorizationRisk(generic('/cosmwasm.wasm.v1.MsgExecuteContract')).level).toBe('high')
		expect(authorizationRisk(generic('/cosmos.authz.v1beta1.MsgGrant')).level).toBe('high')
		expect(authorizationRisk(generic('/cosmos.distribution.v1beta1.MsgSetWithdrawAddress')).level).toBe('high')
		expect(authorizationRisk(generic('/injective.exchange.v2.MsgBatchUpdateOrders')).level).toBe('medium')
		expect(authorizationRisk(generic('/cosmos.gov.v1beta1.MsgVote')).level).toBe('low')
		expect(authorizationRisk(generic('/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward')).level).toBe('low')
		expect(authorizationRisk({ '@type': '/cosmos.bank.v1beta1.SendAuthorization', spend_limit: [] }).level).toBe('high')
		expect(authorizationRisk({ '@type': '/cosmos.bank.v1beta1.SendAuthorization', spend_limit: [{ denom: 'inj', amount: '1' }] }).level).toBe('medium')
	})

	test('the message type each authorization is revoked by', () => {
		expect(msgTypeOf(generic('/cosmos.gov.v1beta1.MsgVote'))).toBe('/cosmos.gov.v1beta1.MsgVote')
		expect(msgTypeOf({ '@type': '/cosmos.bank.v1beta1.SendAuthorization' })).toBe('/cosmos.bank.v1beta1.MsgSend')
		expect(msgTypeOf({ '@type': '/cosmos.staking.v1beta1.StakeAuthorization', authorization_type: 'AUTHORIZATION_TYPE_UNDELEGATE' })).toBe('/cosmos.staking.v1beta1.MsgUndelegate')
		expect(msgTypeOf({ '@type': '/cosmwasm.wasm.v1.ContractExecutionAuthorization' })).toBe('/cosmwasm.wasm.v1.MsgExecuteContract')
		expect(msgTypeOf({ '@type': '/injective.exchange.v2.CreateSpotLimitOrderAuthz' })).toBe('/injective.exchange.v2.MsgCreateSpotLimitOrder')
		expect(msgTypeOf({ '@type': '/some.Unknown' })).toBeUndefined()
	})

	test('fee allowance facts', () => {
		expect(allowanceFacts({ '@type': '/cosmos.feegrant.v1beta1.BasicAllowance', spend_limit: [{ denom: 'inj', amount: '5' }], expiration: '2027-01-01T00:00:00Z' })).toEqual({
			left: [{ denom: 'inj', amount: '5' }],
			expiresAt: Date.parse('2027-01-01T00:00:00Z'),
			only: [],
		})
		const periodic = { '@type': '/cosmos.feegrant.v1beta1.PeriodicAllowance', basic: { spend_limit: [], expiration: null }, period: '86400s', period_can_spend: [{ denom: 'inj', amount: '2' }] }
		expect(allowanceFacts({ '@type': '/cosmos.feegrant.v1beta1.AllowedMsgAllowance', allowance: periodic, allowed_messages: ['/a.Msg'] })).toEqual({
			left: [{ denom: 'inj', amount: '2' }],
			period: '86400s',
			expiresAt: undefined,
			only: ['/a.Msg'],
		})
		expect(allowanceFacts({ '@type': '/cosmos.feegrant.v1beta1.BasicAllowance', spend_limit: [] }).left).toBeUndefined()
	})
})

describe('EVM revokes', () => {
	const a = approval({ spender: '0xF327cF32cd32647bfA09d092Aee5f392464f9888' })
	test('approve(spender, 0) and decreaseAllowance(spender, all)', () => {
		expect(zeroApprove(a)).toEqual({ to: a.token, data: '0x095ea7b3000000000000000000000000f327cf32cd32647bfa09d092aee5f392464f98880000000000000000000000000000000000000000000000000000000000000000' })
		expect(decrease(a).data.slice(0, 10)).toBe('0xa457c2d7')
		expect(BigInt(`0x${decrease(a).data.slice(-64)}`)).toBe(1_000_000n)
	})
	test('operators: setApprovalForAll(op, false), or one NFT approve(0x0, id)', () => {
		const op = operatorRevoke(approval({ kind: 'operator', spender: a.spender }))
		expect(op.data.slice(0, 10)).toBe('0xa22cb465')
		expect(BigInt(`0x${op.data.slice(-64)}`)).toBe(0n)
		const one = operatorRevoke(approval({ kind: 'operator', tokenId: '42' }))
		expect(one.data).toBe(`0x095ea7b3${'0'.repeat(64)}${(42).toString(16).padStart(64, '0')}`)
	})
	test('Permit2 lockdown of every pair at once', () => {
		const call = lockdown([approval({ kind: 'permit2' }), approval({ kind: 'permit2', spender: a.spender })])
		expect(call.to).toBe('0x000000000022D473030F116dDEE9F6B43aC78BA3')
		expect(call.data.slice(0, 10)).toBe('0xcc53287f')
	})
})
