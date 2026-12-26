// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'
import { concat, encodeAbiParameters, encodeFunctionData, getAddress, pad, parseAbi, toHex } from 'viem'

// bun doesn't compile runes, and the describers reach the app's stores (the token list): plain values stand in for them.
const plain = Object.assign((v) => v, { raw: (v) => v, by: (f) => f() })
Object.assign(globalThis, { $state: plain, $derived: plain, $effect: Object.assign(() => {}, { root: () => () => {} }) })
const tokenOf = (denom) => ({ denom, symbol: denom, name: '', decimals: 0, kind: 'erc20', verified: false, sources: ['placeholder'] })
mock.module('$lib/tokens/tokens.svelte', () => ({
	tokens: { list: [], byDenom: {}, prices: {}, listed: true, loaded: true, error: '' },
	pageStands: () => true,
	loadTokens: async () => {},
	refreshPrices: async () => {},
	tokenOf,
	usdValue: () => undefined,
	resolveTokens: async (denoms) => denoms.map(tokenOf),
}))
const { CIRCLE } = await import('$lib/bridge/circle')
const { encode } = await import('$lib/bridge/evm')
const { USDC_DENOM } = await import('$lib/injective/config')
const { bridgeCall } = await import('./cctp')
const { sentenceFor } = await import('./registry')

const ALICE = getAddress('0x1111111111111111111111111111111111111111')
const BOB = getAddress('0x2222222222222222222222222222222222222222')
const RELAYER = getAddress('0x3333333333333333333333333333333333333333')
const USDC = USDC_DENOM.slice('erc20:'.length)
const word = (n) => toHex(n, { size: 32 })
const u32 = (n) => toHex(n, { size: 4 })

/** Circle's message for a burn on network `from`, as MessageTransmitterV2 takes it. */
const message = ({ from = 6, receiver = CIRCLE.tokenMessenger, to = BOB, amount, fee = 0n }) =>
	concat([
		...[1, from, 29].map(u32), word(7n), pad(CIRCLE.tokenMessenger), pad(receiver), word(0n), u32(1000), u32(1000), // on its way
		u32(1), pad(ALICE), pad(to), word(amount), pad(ALICE), word(fee), word(fee), word(0n), // what was burned
	])
const mint = (message) => encodeFunctionData({ abi: parseAbi(['function receiveMessage(bytes message, bytes attestation)']), args: [message, '0x1234'] })
const burn = { amount: 100_000_000n, destinationDomain: 6, mintRecipient: BOB, burnToken: USDC, maxFee: 13_000n, minFinalityThreshold: 1000 }

describe('USDC that arrives', () => {
	test('from where, for whom, and what is left once Circle took its fee', () => {
		const call = bridgeCall({ to: CIRCLE.messageTransmitter.toLowerCase(), input: mint(message({ from: 3, amount: 3_000_000_000n, fee: 419_999n })) })
		expect(call).toEqual({ kind: 'bridge-in', network: 'Arbitrum', amount: 2_999_580_001n, fee: 419_999n, to: BOB })
	})
	test('from a network this app has no name for', () => {
		expect(bridgeCall({ to: CIRCLE.messageTransmitter, input: mint(message({ from: 999, amount: 1n })) }).network).toBe('another network')
	})
	test('another message than a transfer of USDC, a broken one, and another contract are none', () => {
		expect(bridgeCall({ to: CIRCLE.messageTransmitter, input: mint(message({ receiver: RELAYER, amount: 1n })) })).toBeUndefined()
		expect(bridgeCall({ to: CIRCLE.messageTransmitter, input: mint('0x1234') })).toBeUndefined()
		expect(bridgeCall({ to: CIRCLE.messageTransmitter, input: '0x57ecfd28' })).toBeUndefined()
		expect(bridgeCall({ to: RELAYER, input: mint(message({ amount: 1n })) })).toBeUndefined()
		expect(bridgeCall({ to: null, input: '0x' })).toBeUndefined()
	})
})

describe('USDC that leaves', () => {
	const abi = parseAbi([
		'function depositForBurn(uint256, uint32, bytes32, address, bytes32, uint256, uint32)',
		'function depositForBurnWithHook(uint256, uint32, bytes32, address, bytes32, uint256, uint32, bytes)',
	])
	const args = (domain, recipient) => [100_000_000n, domain, recipient, USDC, word(0n), 13_000n, 1000]
	test('to where and for whom, with or without Circle delivering it', () => {
		const expected = { kind: 'bridge-out', network: 'Base', amount: 100_000_000n, fee: 13_000n, to: BOB }
		expect(bridgeCall({ to: CIRCLE.tokenMessenger, input: encodeFunctionData({ abi, functionName: 'depositForBurn', args: args(6, pad(BOB)) }) })).toEqual(expected)
		expect(bridgeCall({ to: CIRCLE.tokenMessenger, input: encodeFunctionData({ abi, functionName: 'depositForBurnWithHook', args: [...args(6, pad(BOB)), '0xabcd'] }) })).toEqual(expected)
	})
	test('to Solana, whose addresses are not EVM ones', () => {
		const call = bridgeCall({ to: CIRCLE.tokenMessenger, input: encodeFunctionData({ abi, functionName: 'depositForBurn', args: args(5, `0x${'ab'.repeat(32)}`) }) })
		expect(call).toMatchObject({ network: 'Solana', to: undefined })
	})
})

describe('in words', () => {
	const tx = (to, input) => ({
		hash: '0x01', block_number: 1, block_unix_timestamp: 1, code: 0, error_log: '', memo: '', logs: [], moves: [],
		messages: [{ type: '/injective.evm.v1.MsgEthereumTx', value: { from: RELAYER, data: { to, value: '0', data: input, nonce: '1' } } }],
	})
	const said = (parts) => parts.map((p) => p.text ?? p.address ?? `${p.amount} ${p.denom}`).join('')
	test('a mint', async () => {
		const { title, parts } = await sentenceFor(tx(CIRCLE.messageTransmitter, mint(message({ amount: 5_000_000n }))))
		expect(title).toBe('Bridge in')
		expect(said(parts)).toBe(`Bridge 5000000 ${USDC_DENOM} from Base to ${BOB}`)
	})
	test('a burn, as this app’s bridge makes it', async () => {
		const input = encode.depositForBurn(burn)
		expect(bridgeCall({ to: CIRCLE.tokenMessenger, input })).toEqual({ kind: 'bridge-out', network: 'Base', amount: 100_000_000n, fee: 13_000n, to: BOB })
		const { title, parts } = await sentenceFor(tx(CIRCLE.tokenMessenger, input))
		expect(title).toBe('Bridge out')
		expect(said(parts)).toBe(`Bridge 100000000 ${USDC_DENOM} to Base`)
	})
})
