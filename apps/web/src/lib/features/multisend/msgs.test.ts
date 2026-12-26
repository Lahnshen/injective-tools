// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { getEip712TypedDataV2 } from '@injectivelabs/sdk-ts'
import { describe, expect, test } from 'bun:test'
import { bech32Encode } from '../../bridge/bech32'
import { cw20TransferMsgs, multiSendMsg } from './msgs'
import { EVM_MESSAGE, planBatches } from './plan'

const SENDER = 'inj1sender'
const pay = (address: string, denom: string, amount: bigint) => ({ address, denom, amount })

describe('multiSendMsg', () => {
	test('one input, equal to the outputs, its coins in byte order', () => {
		// Capitals come before small letters in bytes, not in a dictionary: the chain refuses the dictionary's order.
		const list = [
			pay('inj1a', 'peggy0xdAC1', 5n),
			pay('inj1b', 'factory/inj1x/abc', 1n),
			pay('inj1c', 'peggy0xE28b', 2n),
			pay('inj1a', 'inj', 7_580_000_000_000_000_000n),
			pay('inj1d', 'factory/inj1x/Zed', 3n),
			pay('inj1e', 'inj', 1n),
		]
		const { inputs, outputs } = multiSendMsg(SENDER, list).toData()
		expect(inputs).toEqual([
			{
				address: SENDER,
				coins: [
					{ denom: 'factory/inj1x/Zed', amount: '3' },
					{ denom: 'factory/inj1x/abc', amount: '1' },
					{ denom: 'inj', amount: '7580000000000000001' },
					{ denom: 'peggy0xE28b', amount: '2' },
					{ denom: 'peggy0xdAC1', amount: '5' },
				],
			},
		])
		expect(outputs).toEqual(list.map((p) => ({ address: p.address, coins: [{ denom: p.denom, amount: String(p.amount) }] })))
	})

	test('an address listed more than once gets one payment per token, its amounts added up', () => {
		const { inputs, outputs } = multiSendMsg(SENDER, [pay('inj1a', 'inj', 5n), pay('inj1b', 'inj', 1n), pay('inj1a', 'peggy0xE28b', 3n), pay('inj1a', 'inj', 7n)]).toData()
		expect(inputs[0].coins).toEqual([
			{ denom: 'inj', amount: '13' },
			{ denom: 'peggy0xE28b', amount: '3' },
		])
		expect(outputs).toEqual([
			{ address: 'inj1a', coins: [{ denom: 'inj', amount: '12' }] },
			{ address: 'inj1b', coins: [{ denom: 'inj', amount: '1' }] },
			{ address: 'inj1a', coins: [{ denom: 'peggy0xE28b', amount: '3' }] },
		])
	})
})

describe('cw20TransferMsgs', () => {
	test('a transfer on the token\'s contract per payment', () => {
		const [msg, ...others] = cw20TransferMsgs(SENDER, [pay('inj1a', 'cw20:inj1token', 5n)])
		expect(others).toEqual([])
		expect(msg.toWeb3()).toMatchObject({ sender: SENDER, contract: 'inj1token' })
		expect(JSON.stringify(msg.toWeb3())).toContain('transfer')
	})

	test('an address listed more than once gets one transfer', () => {
		const msgs = cw20TransferMsgs(SENDER, [pay('inj1a', 'cw20:inj1token', 5n), pay('inj1a', 'cw20:inj1token', 6n), pay('inj1a', 'cw20:inj1other', 1n)])
		expect(msgs.map((m) => JSON.stringify(m.toWeb3()).match(/amount\D+(\d+)/)[1])).toEqual(['11', '1'])
	})
})

describe('what an EVM wallet signs', () => {
	const address = (seed: number) => bech32Encode('inj', Uint8Array.from({ length: 20 }, (_, i) => (seed >> (8 * (i % 4))) & 255))
	const MEMO = '“'.repeat(256)

	// MetaMask's security check calls a message over 128 KiB a high-risk request.
	for (const denom of ['inj', 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', 'cw20:inj1xtel2knkt8hmc9dnzpjz6kdmacgcfmlv5f308w'])
		test(`stays under 128 KiB, and close to it: ${denom.slice(0, 5)}`, () => {
			const rows = Array.from({ length: 1_064 }, (_, i) => ({ line: i + 1, address: address(i + 1), denom, amount: 12_345_678_901_234_567_890n }))
			const [batch, ...others] = planBatches(rows, { chars: EVM_MESSAGE })
			expect(others).not.toEqual([])
			const msgs = batch.kind === 'bank' ? [multiSendMsg(address(9_999), batch.recipients)] : cw20TransferMsgs(address(9_999), batch.recipients)
			const typed = getEip712TypedDataV2({
				msgs,
				fee: { amount: [{ denom: 'inj', amount: '12000000000000000' }], gas: '75000000' },
				evmChainId: 1776,
				tx: { memo: MEMO, accountNumber: '1234567', sequence: '12345', timeoutHeight: '197500000', chainId: 'injective-1' },
			})
			const bytes = new TextEncoder().encode(JSON.stringify(typed)).length
			expect(bytes).toBeLessThan(128 * 1024)
			expect(bytes).toBeGreaterThan(120_000)
		})
})
