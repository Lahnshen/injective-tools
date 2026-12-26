// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { encodeFunctionData, erc20Abi, getAddress, parseAbi } from 'viem'
import { evmTransferTx } from '$lib/features/nfts/transfer'
import { nftSend } from './nft-calls'

const FROM = getAddress('0xff867e1f46c023dfc10267af765744ef7999f8f2')
const TO = getAddress('0xe56c15c3c9b4287d4bf036732fe9e43d93a0c57c')
const OTHER = getAddress('0x2da3455b2bbd0474afdd05c8f61e21798da768d2')
const COLLECTION = '0x60527d7a8f8fbc447aaec48c02c989d18fe49da1'
const items = (...ids) => ids.map((tokenId) => ({ tokenId: String(tokenId), amount: 1n }))
const multicall = (...data) => encodeFunctionData({ abi: parseAbi(['function multicall(bytes[] data)']), functionName: 'multicall', args: [data] })
const send = (to, id) => evmTransferTx('erc721', COLLECTION, FROM, to, items(id)).data

describe('what this app sends', () => {
	test('one NFT', () => {
		expect(nftSend(send(TO, 4823248273408n))).toEqual({ from: FROM, to: TO, ids: [4823248273408n], count: 1n })
	})
	test('several of a collection, in a batch', () => {
		const { data } = evmTransferTx('erc721', COLLECTION, FROM, TO, items(1, 2, 3))
		expect(nftSend(data)).toEqual({ from: FROM, to: TO, ids: [1n, 2n, 3n], count: 3n })
	})
	test('copies of ERC-1155 tokens', () => {
		const one = evmTransferTx('erc1155', COLLECTION, FROM, TO, [{ tokenId: '7', amount: 5n }])
		expect(nftSend(one.data)).toEqual({ from: FROM, to: TO, ids: [7n], count: 5n })
		const two = evmTransferTx('erc1155', COLLECTION, FROM, TO, [{ tokenId: '7', amount: 5n }, { tokenId: '8', amount: 1n }])
		expect(nftSend(two.data)).toEqual({ from: FROM, to: TO, ids: [7n, 8n], count: 6n })
	})
})

describe('anything else', () => {
	test('a batch to two recipients, with another call in it, empty, or in a batch', () => {
		const transfer = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [TO, 1n] })
		expect(nftSend(multicall(send(TO, 1), send(OTHER, 2)))).toBeUndefined()
		expect(nftSend(multicall(send(TO, 1), transfer))).toBeUndefined()
		expect(nftSend(multicall())).toBeUndefined()
		expect(nftSend(multicall(multicall(send(TO, 1))))).toBeUndefined()
	})
	test('other methods, a plain send, and data cut short', () => {
		expect(nftSend('0x')).toBeUndefined()
		expect(nftSend('0xa9059cbb')).toBeUndefined()
		expect(nftSend(send(TO, 1).slice(0, 80))).toBeUndefined()
	})
})
