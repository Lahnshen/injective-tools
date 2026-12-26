// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { decodeFunctionData, encodeFunctionResult, parseAbi } from 'viem'
import { balancesCsv, hasBalance, isEmpty, MULTICALL3, multicallBalances, multicallData, sortRows, totals } from './balances'

const ABI = parseAbi([
	'struct Call3 { address target; bool allowFailure; bytes callData; }',
	'struct Result { bool success; bytes returnData; }',
	'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
])
const A = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
const TOKEN = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}`

describe('multicall', () => {
	test('INJ asks Multicall3 itself, a token its own contract; every call may fail alone', () => {
		const { args } = decodeFunctionData({ abi: ABI, data: multicallData([{ account: A, method: { kind: 'native' } }, { account: A, method: { kind: 'erc20', address: TOKEN } }]) })
		const [calls] = args
		expect(calls.map((c) => [c.target, c.allowFailure])).toEqual([
			[MULTICALL3, true],
			[TOKEN, true],
		])
		expect(calls[0].callData.slice(0, 10)).toBe('0x4d2301cc') // getEthBalance(address)
		expect(calls[1].callData.slice(0, 10)).toBe('0x70a08231') // balanceOf(address)
		expect(calls[1].callData.toLowerCase()).toContain(A.slice(2).toLowerCase())
	})
	test('reads balances past 2^53; a failed call is undefined', () => {
		const big = 123456789012345678901234567n
		const result = encodeFunctionResult({
			abi: ABI,
			functionName: 'aggregate3',
			result: [
				{ success: true, returnData: word(big) },
				{ success: false, returnData: '0x' },
				{ success: true, returnData: '0x' },
				{ success: true, returnData: word(0n) },
			],
		})
		expect(multicallBalances(result, 4)).toEqual([big, undefined, undefined, 0n])
		expect(() => multicallBalances(result, 3)).toThrow()
	})
})

const row = (n, text, cells) => ({ n, text, injective: text, cells })
const rows = [row(1, 'b', { inj: 5n, usdc: 0n }), row(2, 'a', { inj: 0n, usdc: 0n }), row(3, 'c', { inj: 'failed', usdc: 7n }), row(4, 'd', { inj: undefined, usdc: 1n })]
const denoms = ['inj', 'usdc']

describe('the table', () => {
	test('totals add only what was read', () => {
		expect(totals(rows, denoms)).toEqual({ inj: 5n, usdc: 8n })
	})
	test('with a balance, empty', () => {
		expect(rows.filter((r) => hasBalance(r, denoms)).map((r) => r.n)).toEqual([1, 3, 4])
		expect(rows.filter((r) => isEmpty(r, denoms)).map((r) => r.n)).toEqual([2])
	})
	test('sorting: biggest first, unknown last either way', () => {
		const worth = (r) => (r.n === 3 ? undefined : r.n)
		expect(sortRows(rows, 'denom:inj', false, worth).map((r) => r.n)).toEqual([1, 2, 3, 4])
		expect(sortRows(rows, 'denom:inj', true, worth).map((r) => r.n)).toEqual([2, 1, 3, 4])
		expect(sortRows(rows, 'denom:usdc', false, worth).map((r) => r.n)).toEqual([3, 4, 1, 2])
		expect(sortRows(rows, 'worth', false, worth).map((r) => r.n)).toEqual([4, 2, 1, 3])
		expect(sortRows(rows, 'address', true, worth).map((r) => r.text)).toEqual(['a', 'b', 'c', 'd'])
		expect(sortRows(rows, 'n', false, worth).map((r) => r.n)).toEqual([4, 3, 2, 1])
	})
	test('CSV: exact amounts, blank when unknown, symbols made safe', () => {
		const tokens = [
			{ denom: 'inj', symbol: 'INJ', decimals: 18 },
			{ denom: 'usdc', symbol: '=HYPER,LINK', decimals: 6 },
		]
		const csv = balancesCsv([row(1, '0xAbC', { inj: 10n ** 18n + 1n, usdc: 'failed' })], tokens, () => 12.345)
		expect(csv).toBe(`address,INJ,"'=HYPER,LINK",worth_usd\n0xAbC,1.000000000000000001,,12.35\n`)
	})
})
