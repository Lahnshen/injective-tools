// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, mock, test } from 'bun:test'

// The ABI of the standard calls lives beside the token registry, which needs Svelte's runes.
mock.module('$lib/tokens/tokens.svelte', () => ({ tokens: { list: [], byDenom: {}, prices: {} } }))
const { decodeCall, decodeStandard, methodName } = await import('./signatures')
import { encodeFunctionData, parseAbi } from 'viem'

const A = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'

test('a call decodes with a signature from the database, names empty, values as Blockscout gives them', () => {
	const abi = parseAbi(['function swap((address,uint256)[] legs, bool exact, bytes data)'])
	const input = encodeFunctionData({ abi, functionName: 'swap', args: [[[A, 5n]], true, '0xabcd'] })
	const d = decodeCall(input, 'swap((address,uint256)[],bool,bytes)')
	expect(d.method_call).toBe('swap((address,uint256)[], bool, bytes)')
	expect(d.method_id).toBe(input.slice(0, 10))
	expect(d.parameters).toEqual([
		{ name: '', type: '(address,uint256)[]', value: [[A, '5']] },
		{ name: '', type: 'bool', value: 'true' },
		{ name: '', type: 'bytes', value: '0xabcd' },
	])
	expect(methodName(d.method_call)).toBe('swap')
})

test('a signature that only shares the selector, or leaves bytes over, does not count', () => {
	const input = encodeFunctionData({ abi: parseAbi(['function multicall(bytes[] data)']), functionName: 'multicall', args: [['0x12345678']] })
	expect(decodeCall(input, 'multicall(bytes[])')).not.toBeNull()
	expect(decodeCall(`${input}00`, 'multicall(bytes[])')).toBeNull()
	expect(decodeCall(input, 'transfer(address,uint256)')).toBeNull()
	expect(decodeCall(input, 'not a signature')).toBeNull()
	// 0x00000000 is shared by many names: only the one whose encoding gives the input back counts.
	expect(decodeCall('0x00000000', 'relay0JqUC4ht0CQz()')).not.toBeNull()
	expect(decodeCall('0x00000000', 'wfjizxua(uint256,uint256[])')).toBeNull()
})

test('the standard calls decode with their parameter names', () => {
	const input = encodeFunctionData({ abi: parseAbi(['function transfer(address to, uint256 value)']), functionName: 'transfer', args: [A, 10n] })
	expect(decodeStandard(input)).toEqual({
		method_call: 'transfer(address to, uint256 value)',
		method_id: '0xa9059cbb',
		parameters: [
			{ name: 'to', type: 'address', value: A },
			{ name: 'value', type: 'uint256', value: '10' },
		],
	})
	expect(decodeStandard('0xd0e30db0').method_call).toBe('deposit()')
	expect(decodeStandard('0xac9650d8')).toBeNull()
})
