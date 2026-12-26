// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { afterEach, describe, expect, mock, test } from 'bun:test'
import { encodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, pad } from 'viem'

// bun doesn't compile runes, and the describers reach the app's stores (the token list): plain values stand in for them.
const plain = Object.assign((v) => v, { raw: (v) => v, by: (f) => f() })
Object.assign(globalThis, { $state: plain, $derived: plain, $effect: Object.assign(() => {}, { root: () => () => {} }) })
const INJ = { denom: 'inj', symbol: 'INJ', name: 'Injective', decimals: 18, kind: 'native', verified: true, sources: ['injective-lists'] }
// The made-up token (0x3333…) is listed as TKN; any other is a placeholder.
const TKN = { denom: 'erc20:0x3333333333333333333333333333333333333333', symbol: 'TKN', name: 'Token', decimals: 6, kind: 'erc20', verified: true, sources: ['injective-lists'] }
const tokenOf = (denom) =>
	denom === 'inj' ? INJ : denom.toLowerCase() === TKN.denom ? TKN : { denom, symbol: denom, name: '', decimals: 0, kind: 'erc20', verified: false, sources: ['placeholder'] }
mock.module('$lib/tokens/tokens.svelte', () => ({
	tokens: { list: [INJ], byDenom: { inj: INJ }, prices: {}, listed: true, loaded: true, error: '' },
	pageStands: () => true,
	loadTokens: async () => {},
	refreshPrices: async () => {},
	tokenOf,
	usdValue: () => undefined,
	resolveTokens: async (denoms) => denoms.map(tokenOf),
}))
const { WINJ_ADDRESS } = await import('$lib/features/wrap/winj')
const { sentenceFor } = await import('../describe/registry')
const { EVM_START, WINDOW, contractTx, contractTxs, indexedTxs, newHashes, nextWindows } = await import('./contract-txs')

const ALICE = getAddress('0x1111111111111111111111111111111111111111')
const BOB = getAddress('0x2222222222222222222222222222222222222222')
const TOKEN = getAddress('0x3333333333333333333333333333333333333333')
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const DEPOSIT = '0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c'

describe('the windows it reads', () => {
	test('back from the head, 9,900 blocks each', () => {
		expect(nextWindows(197_600_000, 2)).toEqual([
			[197_600_000 - WINDOW + 1, 197_600_000],
			[197_600_000 - 2 * WINDOW + 1, 197_600_000 - WINDOW],
		])
	})
	test('none below the EVM start', () => {
		expect(nextWindows(EVM_START + 100, 4)).toEqual([[EVM_START, EVM_START + 100]])
		expect(nextWindows(EVM_START - 1, 4)).toEqual([])
	})
})

describe('the transactions of the logs', () => {
	const log = (hash, block, index) => ({ transactionHash: hash, blockNumber: `0x${block.toString(16)}`, transactionIndex: `0x${index.toString(16)}` })
	test('newest first, each once, none already given', () => {
		const logs = [log('0xA1', 10, 0), log('0xb2', 12, 3), log('0xa1', 10, 0), log('0xc3', 12, 5), log('0xd4', 11, 0)]
		expect(newHashes(logs, new Set(['0xd4']))).toEqual([
			{ hash: '0xc3', block: 12 },
			{ hash: '0xb2', block: 12 },
			{ hash: '0xa1', block: 10 },
		])
	})
	test('the calls the node’s index knows, by their EVM hash', () => {
		const tx = (height, hash) => ({
			height,
			tx_result: { events: [{ type: 'message', attributes: [{ key: 'module', value: 'evm' }] }, { type: 'ethereum_tx', attributes: [{ key: 'amount', value: '0' }, ...(hash ? [{ key: 'ethereumTxHash', value: hash }] : [])] }] },
		})
		expect(indexedTxs({ result: { txs: [tx('197573529', '0xAB'), tx('197569443', undefined), tx('196382968', '0xcd')] } })).toEqual([
			{ hash: '0xab', block: 197573529 },
			{ hash: '0xcd', block: 196382968 },
		])
		expect(indexedTxs({ result: { txs: [] } })).toEqual([])
		expect(indexedTxs({})).toEqual([])
	})
})

const rpcTx = (to, input, value = 0n) => ({
	hash: '0xabc0000000000000000000000000000000000000000000000000000000000001',
	blockNumber: '0xbc614e',
	transactionIndex: '0x0',
	from: ALICE.toLowerCase(),
	to: to.toLowerCase(),
	value: `0x${value.toString(16)}`,
	gas: '0x30d40',
	input,
	nonce: '0x7',
	type: '0x2',
	maxFeePerGas: '0x9502f9000',
})
const receipt = (logs, status = '0x1') => ({ status, gasUsed: '0x5208', contractAddress: null, logs })
const E18 = 10n ** 18n

describe('a node transaction as the list shows it', () => {
	test('a wINJ deposit', async () => {
		const tx = rpcTx(WINJ_ADDRESS, '0xd0e30db0', 2n * E18)
		const made = contractTx(tx, receipt([{ address: WINJ_ADDRESS, topics: [DEPOSIT, pad(ALICE)], data: encodeAbiParameters([{ type: 'uint256' }], [2n * E18]), logIndex: '0x0' }]), 1_766_000_000_000)
		expect(made.code).toBe(0)
		expect(made.block_number).toBe(12_345_678)
		expect(made.block_unix_timestamp).toBe(1_766_000_000_000)
		expect(made.messages[0]).toEqual({
			type: '/injective.evm.v1.MsgEthereumTx',
			value: { from: ALICE, data: { to: getAddress(WINJ_ADDRESS), value: (2n * E18).toString(), data: '0xd0e30db0', nonce: '7' } },
		})
		expect(made.moves).toContainEqual({ from: ALICE, to: getAddress(WINJ_ADDRESS), denom: 'inj', amount: 2n * E18 })
		const { title } = await sentenceFor(made)
		expect(title).toBe('Wrap INJ')
	})

	test('an ERC-20 transfer', async () => {
		const input = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [BOB, 5_000_000n] })
		const transfer = { address: TOKEN.toLowerCase(), topics: [TRANSFER, pad(ALICE.toLowerCase()), pad(BOB.toLowerCase())], data: encodeAbiParameters([{ type: 'uint256' }], [5_000_000n]), logIndex: '0x0' }
		const made = contractTx(rpcTx(TOKEN, input), receipt([transfer]), 1_766_000_000_000)
		expect(made.moves).toHaveLength(1)
		expect(made.moves[0].amount).toBe(5_000_000n)
		expect(made.moves[0].denom.toLowerCase()).toBe(`erc20:${TOKEN.toLowerCase()}`)
		const { title, parts } = await sentenceFor(made)
		expect(title).toBe('Transfer token')
		expect(parts.map((p) => p.kind)).toEqual(['text', 'amount', 'text', 'address'])
		expect(parts[1]).toMatchObject({ denom: TKN.denom.replace('0x3333333333333333333333333333333333333333', TOKEN) })
		expect(parts[3]).toMatchObject({ address: BOB })
	})

	test('a reverted one fails and moves nothing', () => {
		const made = contractTx(rpcTx(WINJ_ADDRESS, '0xd0e30db0', E18), receipt([], '0x0'), 1)
		expect(made.code).toBe(1)
		expect(made.moves).toEqual([])
	})
})

describe('a page of them, from a node', () => {
	const HEAD = 197_600_000
	const NEVER = new Promise(() => {})
	const hash = (n) => `0x${n.toString(16).padStart(64, '0')}`
	const hexed = (n) => `0x${n.toString(16)}`
	const real = globalThis.fetch
	afterEach(() => {
		globalThis.fetch = real
	})

	/** A node: `logs(from, to)` are the blocks with a transaction in a window (a promise that never settles: it hangs), `index` those of its index. */
	function node({ logs, index = [] }) {
		const asked = []
		const answer = async ({ method, params: [arg] }) => {
			if (method === 'eth_blockNumber') return hexed(HEAD)
			if (method === 'eth_getBlockByNumber') return { timestamp: hexed(Number(arg) / 100) }
			if (method === 'eth_getTransactionByHash') return { ...rpcTx(TOKEN, '0x'), hash: arg, blockNumber: hexed(Number(BigInt(arg))) }
			if (method === 'eth_getTransactionReceipt') return receipt([])
			const [from, to] = [Number(arg.fromBlock), Number(arg.toBlock)]
			asked.push([from, to])
			return (await logs(from, to, asked.length)).map((block) => ({ transactionHash: hash(block), blockNumber: hexed(block), transactionIndex: '0x0' }))
		}
		globalThis.fetch = async (url, init) => {
			if (String(url).includes('tx_search')) {
				const txs = (await index).map((block) => ({ height: String(block), tx_result: { events: [{ type: 'ethereum_tx', attributes: [{ key: 'ethereumTxHash', value: hash(block) }] }] } }))
				return Response.json({ result: { txs } })
			}
			return Response.json(await Promise.all(JSON.parse(init.body).map(async (call) => ({ id: call.id, result: await answer(call) }))))
		}
		return asked
	}
	const page = (next) => next(0, 20, new AbortController().signal)
	const blocks = ({ items }) => items.map((tx) => tx.block_number)
	const last = (count, from = HEAD) => Array.from({ length: count }, (_, i) => from - i)

	test('full from the newest blocks: nobody waits for the older ones, nor for the index', async () => {
		node({ logs: (_, to) => (to === HEAD ? last(25) : NEVER), index: NEVER })
		const first = await page(contractTxs(TOKEN))
		expect(blocks(first)).toEqual(last(20))
		expect(first.total).toBe(Infinity)
	})

	test('a router that logs nothing: the calls to it, each once, then what lies further back', async () => {
		const calls = [HEAD - 50_000, HEAD - 90_000]
		node({ logs: (from, to) => [HEAD - 50_000, HEAD - 300_000].filter((b) => b >= from && b <= to), index: calls })
		const next = contractTxs(TOKEN)
		expect(blocks(await page(next))).toEqual(calls)
		expect(blocks(await page(next))).toEqual([HEAD - 300_000])
	})

	test('a node that hangs is asked again', async () => {
		const asked = node({ logs: (_, to, nth) => (nth <= 4 ? NEVER : to === HEAD ? last(20) : []) })
		expect(blocks(await page(contractTxs(TOKEN)))).toEqual(last(20))
		expect(asked).toHaveLength(8)
	})
})
