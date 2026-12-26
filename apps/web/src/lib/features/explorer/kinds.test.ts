// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { inPart, kindCounts, kindOf, kindOfType } from './kinds'

const tx = (type, value = {}) => ({ messages: [{ type, value }] })

describe('block kinds', () => {
	test('a message type has a kind', () => {
		expect(kindOfType('/injective.exchange.v1beta1.MsgBatchUpdateOrders')).toBe('trading')
		expect(kindOfType('/injective.exchange.v2.MsgDeposit')).toBe('transfer')
		expect(kindOfType('/injective.oracle.v1beta1.MsgRelayPythPrices')).toBe('oracle')
		expect(kindOfType('/cosmos.bank.v1beta1.MsgMultiSend')).toBe('transfer')
		expect(kindOfType('/ibc.core.client.v1.MsgUpdateClient')).toBe('bridge')
		expect(kindOfType('/injective.evm.v1.MsgEthereumTx')).toBe('evm')
		expect(kindOfType('/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward')).toBe('stake')
		expect(kindOfType('/cosmos.gov.v1.MsgVote')).toBe('governance')
		expect(kindOfType('/something.Else')).toBe('other')
	})

	test('an authz exec is the kind of what it runs', () => {
		expect(kindOf(tx('/cosmos.authz.v1beta1.MsgExec', { msgs: [{ '@type': '/injective.oracle.v1beta1.MsgRelayPriceFeedPrice' }] }))).toBe('oracle')
		expect(kindOf({ messages: [] })).toBe('other')
	})

	test('counts, most first; past seven parts the rest is Other', () => {
		const txs = [
			...Array(5).fill(tx('/injective.oracle.v1beta1.MsgRelayPythPrices')),
			...Array(3).fill(tx('/injective.exchange.v2.MsgBatchUpdateOrders')),
			tx('/x.Unknown'),
		]
		expect(kindCounts(txs)).toEqual([
			{ kind: 'oracle', count: 5 },
			{ kind: 'trading', count: 3 },
			{ kind: 'other', count: 1 },
		])
		const all = [
			'/injective.exchange.v2.MsgCreateSpotLimitOrder',
			'/injective.oracle.v1beta1.MsgRelayPythPrices',
			'/cosmos.bank.v1beta1.MsgSend',
			'/cosmwasm.wasm.v1.MsgExecuteContract',
			'/injective.evm.v1.MsgEthereumTx',
			'/ibc.core.client.v1.MsgUpdateClient',
			'/cosmos.staking.v1beta1.MsgDelegate',
			'/cosmos.gov.v1.MsgVote',
		].map((t) => tx(t))
		const parts = kindCounts(all)
		expect(parts.length).toBe(7)
		expect(parts.at(-1)).toEqual({ kind: 'other', count: 2 })
		// A kind without a part of its own belongs to Other.
		expect(inPart(all[7], 'other', parts)).toBe(true)
		expect(inPart(all[0], 'trading', parts)).toBe(true)
	})
})
