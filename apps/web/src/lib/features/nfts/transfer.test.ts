// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { decodeFunctionData, getAddress, parseAbi } from 'viem'
import { evmTransferTx, MAX_EVM_NFTS, whyNotSendable } from './transfer'

const FROM = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
const TO = getAddress('0x8c4d90155db7827f5e6b67768045f5f5a4792417')
const COLLECTION = '0x8b6a6c0d1e3a3e4ba4e5b6a24e1b7b2b0c0d0e0f'

const abi = parseAbi([
	'function safeTransferFrom(address from, address to, uint256 tokenId)',
	'function multicall(bytes[] data) returns (bytes[] results)',
	'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
	'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)',
])
const items = (ids: string[], amount = 1n) => ids.map((tokenId) => ({ tokenId, amount }))

describe('ERC-721', () => {
	test('one: safeTransferFrom on the collection', () => {
		const tx = evmTransferTx('erc721', COLLECTION, FROM, TO, items(['5394478923776']))
		expect(tx.to).toBe(getAddress(COLLECTION))
		expect(tx.data.slice(0, 10)).toBe('0x42842e0e')
		const call = decodeFunctionData({ abi, data: tx.data })
		expect(call.args).toEqual([FROM, TO, 5394478923776n])
	})
	test('several: one multicall of safeTransferFroms, in order', () => {
		const ids = ['20525648707584', '5394478923776', '1', '115792089237316195423570985008687907853269984665640564039457584007913129639935']
		const tx = evmTransferTx('erc721', COLLECTION, FROM, TO, items(ids))
		expect(tx.data.slice(0, 10)).toBe('0xac9650d8')
		const outer = decodeFunctionData({ abi, data: tx.data })
		expect(outer.functionName).toBe('multicall')
		const inner = outer.args[0].map((data) => {
			expect(data.slice(0, 10)).toBe('0x42842e0e')
			return decodeFunctionData({ abi, data })
		})
		expect(inner.map((c) => c.args[0])).toEqual(ids.map(() => FROM))
		expect(inner.map((c) => c.args[1])).toEqual(ids.map(() => TO))
		expect(inner.map((c) => c.args[2])).toEqual(ids.map(BigInt))
	})
	test(`${MAX_EVM_NFTS} at most, and at least one`, () => {
		const ids = Array.from({ length: MAX_EVM_NFTS }, (_, i) => String(i))
		const tx = evmTransferTx('erc721', COLLECTION, FROM, TO, items(ids))
		// MetaMask refuses more than 128 KiB of data; 200 are about 40 KB.
		expect((tx.data.length - 2) / 2).toBeLessThan(48_000)
		expect(() => evmTransferTx('erc721', COLLECTION, FROM, TO, items([...ids, '200']))).toThrow()
		expect(() => evmTransferTx('erc721', COLLECTION, FROM, TO, [])).toThrow()
	})
})

describe('ERC-1155', () => {
	test('one: safeTransferFrom with its amount', () => {
		const tx = evmTransferTx('erc1155', COLLECTION, FROM, TO, items(['7'], 3n))
		expect(tx.data.slice(0, 10)).toBe('0xf242432a')
		expect(decodeFunctionData({ abi, data: tx.data }).args).toEqual([FROM, TO, 7n, 3n, '0x'])
	})
	test('several: safeBatchTransferFrom, ids and amounts in order', () => {
		const tx = evmTransferTx('erc1155', COLLECTION, FROM, TO, [
			{ tokenId: '9', amount: 2n },
			{ tokenId: '4', amount: 1n },
		])
		expect(tx.data.slice(0, 10)).toBe('0x2eb2c2d6')
		const call = decodeFunctionData({ abi, data: tx.data })
		expect(call.functionName).toBe('safeBatchTransferFrom')
		expect(call.args).toEqual([FROM, TO, [9n, 4n], [2n, 1n], '0x'])
	})
})

describe('whyNotSendable', () => {
	const base = { tokenId: '1', transferable: true, standard: 'erc721' }
	test('reasons', () => {
		expect(whyNotSendable(base, true)).toBeUndefined()
		expect(whyNotSendable({ ...base, tokenId: '' }, true)).toBe('Its number couldn’t be read right now')
		expect(whyNotSendable({ ...base, transferable: false }, true)).toBe('The collection blocks transfers')
		expect(whyNotSendable(base, false)).toBe('Needs an EVM wallet')
		expect(whyNotSendable({ ...base, standard: 'cw721' }, false)).toBeUndefined()
	})
})
