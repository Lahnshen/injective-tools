// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { encodeAbiParameters, encodeErrorResult, encodeFunctionResult } from 'viem'
import { bech32Encode } from '../../../bridge/bech32'
import { compactJson, contractFunctions, decodeOutputs, encodeCall, formatValue, parseArg, placeholderOf, revertReason, withSeparators } from './abi'

const p = (type: string, extra = {}) => ({ type, name: 'x', ...extra })
const value = (type: string, text: string, extra = {}) => {
	const r = parseArg(p(type, extra), text)
	if (!r.ok) throw new Error(`${type} ${text}: ${r.error}`)
	return r.value
}
const error = (type: string, text: string, extra = {}) => {
	const r = parseArg(p(type, extra), text)
	if (r.ok) throw new Error(`${type} ${text} parsed`)
	return r.error
}

const ADDRESS = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'

describe('contractFunctions', () => {
	const abi = [
		{ type: 'constructor', inputs: [], stateMutability: 'nonpayable' },
		{ type: 'function', name: 'name', inputs: [], outputs: [{ type: 'string', name: '' }], stateMutability: 'view' },
		{ type: 'function', name: 'transfer', inputs: [{ type: 'address', name: 'to' }, { type: 'uint256', name: 'v' }], outputs: [], stateMutability: 'nonpayable' },
		{ type: 'event', name: 'Transfer', inputs: [] },
		{ type: 'function', name: 'permit', inputs: [{ type: 'bytes', name: 's' }], outputs: [], stateMutability: 'nonpayable' },
		{ type: 'function', name: 'permit', inputs: [{ type: 'uint8', name: 'v' }, { type: 'tuple', name: 't', components: [{ type: 'address' }, { type: 'uint256[]' }] }], outputs: [], stateMutability: 'nonpayable' },
		{ type: 'function', name: 'version', inputs: [], outputs: [{ type: 'string', name: '' }], stateMutability: 'pure' },
		{ type: 'function', name: 'deposit', inputs: [], outputs: [], stateMutability: 'payable' },
		// Pre-0.4.16 ABIs: constant / payable, no stateMutability.
		{ type: 'function', name: 'legacyRead', inputs: [], outputs: [{ type: 'uint256', name: '' }], constant: true },
		{ type: 'function', name: 'legacyPay', inputs: [], outputs: [], constant: false, payable: true },
	]

	test('read: view and pure, in ABI order', () => {
		expect(contractFunctions(abi, 'read').map((f) => f.label)).toEqual(['name', 'version', 'legacyRead'])
	})

	test('write: the rest, overloads labelled by signature, payable flagged', () => {
		const write = contractFunctions(abi, 'write')
		expect(write.map((f) => f.label)).toEqual(['transfer', 'permit(bytes)', 'permit(uint8,(address,uint256[]))', 'deposit', 'legacyPay'])
		expect(write.filter((f) => f.payable).map((f) => f.fn.name)).toEqual(['deposit', 'legacyPay'])
		expect(write[0].signature).toBe('transfer(address,uint256)')
	})
})

describe('parseArg', () => {
	test('address: 0x in any case, inj1, checksum checked when mixed case', () => {
		expect(value('address', ADDRESS.toLowerCase())).toBe(ADDRESS)
		expect(value('address', ` ${ADDRESS.toUpperCase().replace('0X', '0x')} `)).toBe(ADDRESS)
		const inj = bech32Encode('inj', Uint8Array.from(Buffer.from(ADDRESS.slice(2), 'hex')))
		expect(value('address', inj)).toBe(ADDRESS)
		expect(error('address', ADDRESS.replace('C59', 'c59'))).toBe('Wrong checksum')
		expect(error('address', '0x1234')).toBe('Not an address')
		expect(error('address', 'inj1abc')).toBe('Not an address')
		expect(error('address', '')).toBe('Required')
	})

	test('uint/int: decimal, separators, hex, exponents, ranges', () => {
		expect(value('uint256', '1,000,000')).toBe(1000000n)
		expect(value('uint256', '1_000 000')).toBe(1000000n)
		expect(value('uint256', '0xff')).toBe(255n)
		expect(value('uint256', '1e18')).toBe(10n ** 18n)
		expect(value('uint256', '1.5e6')).toBe(1500000n)
		expect(value('uint256', '.5e1')).toBe(5n)
		expect(value('uint', '115792089237316195423570985008687907853269984665640564039457584007913129639935')).toBe((1n << 256n) - 1n)
		expect(value('int8', '-128')).toBe(-128n)
		expect(value('uint8', '255')).toBe(255n)
		expect(error('uint8', '256')).toBe('Out of range for uint8')
		expect(error('int8', '128')).toBe('Out of range for int8')
		expect(error('uint256', '-1')).toBe('Must not be negative')
		expect(error('uint256', '1.5')).toBe('Not a whole number')
		expect(error('uint256', '1.55e1')).toBe('Not a whole number')
		expect(error('uint256', 'abc')).toBe('Not a whole number')
		expect(error('uint256', '1,5')).toBe('Not a whole number')
	})

	test('bool', () => {
		expect(value('bool', 'true')).toBe(true)
		expect(value('bool', 'False')).toBe(false)
		expect(value('bool', '1')).toBe(true)
		expect(error('bool', 'yes')).toBe('true or false')
	})

	test('bytesN and bytes', () => {
		const word = `0x${'Ab'.repeat(32)}`
		expect(value('bytes32', word)).toBe(word.toLowerCase())
		expect(error('bytes32', '0x1234')).toBe('Expected 0x + 64 hex digits')
		expect(value('bytes4', '0xa9059cbb')).toBe('0xa9059cbb')
		expect(value('bytes', '0x')).toBe('0x')
		expect(value('bytes', '0xDEAD')).toBe('0xdead')
		expect(error('bytes', '0xabc')).toBe('Expected 0x + hex bytes')
		expect(error('bytes', '')).toBe('Required')
	})

	test('string: as typed, empty allowed', () => {
		expect(value('string', '  hi, there ')).toBe('  hi, there ')
		expect(value('string', '')).toBe('')
	})

	test('arrays: JSON, bare values, fixed length, nested', () => {
		expect(value('uint256[]', '[1, "2", "0x03"]')).toEqual([1n, 2n, 3n])
		expect(value('address[]', `[${ADDRESS.toLowerCase()}, ${ADDRESS}]`)).toEqual([ADDRESS, ADDRESS])
		expect(value('bool[2]', '[true, 0]')).toEqual([true, false])
		expect(value('uint8[][]', '[[1], [2, 3], []]')).toEqual([[1n], [2n, 3n], []])
		expect(value('string[]', '["a, b", "c"]')).toEqual(['a, b', 'c'])
		expect(error('uint256[3]', '[1, 2]')).toBe('Expected 3 items')
		expect(error('uint8[]', '[1, 300]')).toBe('[1]: Out of range for uint8')
		expect(error('uint256[]', '[12345678901234567890]')).toBe('[0]: Quote large numbers')
		expect(error('uint256[]', '1, 2')).toBe('Expected a JSON array')
		expect(error('uint256[]', '')).toBe('Required')
	})

	test('tuples: positional or by name; viem gets an object when every field is named', () => {
		const named = { components: [{ type: 'address', name: 'to' }, { type: 'uint256', name: 'amount' }] }
		expect(value('tuple', `["${ADDRESS}", 5]`, named)).toEqual({ to: ADDRESS, amount: 5n })
		expect(value('tuple', `{"amount": "7", "to": "${ADDRESS}"}`, named)).toEqual({ to: ADDRESS, amount: 7n })
		expect(error('tuple', `{"to": "${ADDRESS}"}`, named)).toBe('amount: Required')
		expect(error('tuple', '[1]', named)).toBe('Expected 2 fields')
		const unnamed = { components: [{ type: 'bool' }, { type: 'uint8[]' }] }
		expect(value('tuple', '[true, [1, 2]]', unnamed)).toEqual([true, [1n, 2n]])
		expect(value('tuple[]', `[[${ADDRESS}, 1], [${ADDRESS}, 2]]`, named)).toEqual([
			{ to: ADDRESS, amount: 1n },
			{ to: ADDRESS, amount: 2n },
		])
		expect(error('tuple[]', '[[1, 1]]', named)).toBe('[0]: to: Not an address')
	})

	test('placeholders', () => {
		expect(placeholderOf(p('address'))).toBe('0x… or inj1…')
		expect(placeholderOf(p('bytes32'))).toBe('0x… (32 bytes)')
		expect(placeholderOf(p('uint256[]'))).toBe('[uint256, …]')
		expect(placeholderOf(p('tuple', { components: [{ type: 'address' }, { type: 'uint256[]' }] }))).toBe('[address, uint256[]]')
	})
})

describe('outputs', () => {
	test('formatValue for each kind', () => {
		expect(formatValue(p('address'), ADDRESS.toLowerCase())).toEqual({ kind: 'address', value: ADDRESS })
		expect(formatValue(p('uint256'), 1234567890123456789012n)).toEqual({ kind: 'number', text: '1,234,567,890,123,456,789,012' })
		expect(formatValue(p('int256'), '-1000')).toEqual({ kind: 'number', text: '-1,000' })
		expect(formatValue(p('uint8'), 6)).toEqual({ kind: 'number', text: '6' })
		expect(formatValue(p('bool'), true)).toEqual({ kind: 'text', text: 'true' })
		expect(formatValue(p('string'), 'USDC')).toEqual({ kind: 'text', text: 'USDC' })
		expect(formatValue(p('bytes32'), '0xabcd')).toEqual({ kind: 'hex', text: '0xabcd' })
		expect(formatValue(p('uint256[]'), [1n, 2n])).toEqual({ kind: 'json', text: '[1, 2]' })
		expect(formatValue(p('tuple', { components: [] }), { to: ADDRESS, amount: 5n })).toEqual({ kind: 'json', text: `{"to": "${ADDRESS}", "amount": 5}` })
	})

	test('withSeparators and compactJson', () => {
		expect(withSeparators(0n)).toBe('0')
		expect(withSeparators(999n)).toBe('999')
		expect(withSeparators(-1234n)).toBe('-1,234')
		expect(compactJson([true, 'a,1', [-5n]])).toBe('[true, "a,1", [-5]]')
	})

	test('decodeOutputs: one output, several, named, none', () => {
		const one = { type: 'function', name: 'decimals', inputs: [], outputs: [{ type: 'uint8', name: '' }], stateMutability: 'view' }
		expect(decodeOutputs(one, encodeFunctionResult({ abi: [one], functionName: 'decimals', result: 6 }))).toEqual([{ name: '', type: 'uint8', shown: { kind: 'number', text: '6' } }])
		const two = {
			type: 'function',
			name: 'getReserves',
			inputs: [],
			outputs: [
				{ type: 'uint112', name: 'reserve0' },
				{ type: 'address', name: 'token' },
			],
			stateMutability: 'view',
		}
		const data = encodeAbiParameters(two.outputs, [5000n, ADDRESS])
		expect(decodeOutputs(two, data)).toEqual([
			{ name: 'reserve0', type: 'uint112', shown: { kind: 'number', text: '5,000' } },
			{ name: 'token', type: 'address', shown: { kind: 'address', value: ADDRESS } },
		])
		const none = { type: 'function', name: 'ping', inputs: [], outputs: [], stateMutability: 'view' }
		expect(decodeOutputs(none, '0x')).toEqual([])
	})

	test('encodeCall picks the overload it is given', () => {
		const balanceOf = { type: 'function', name: 'balanceOf', inputs: [{ type: 'address', name: 'a' }], outputs: [{ type: 'uint256', name: '' }], stateMutability: 'view' }
		expect(encodeCall(balanceOf, [ADDRESS])).toBe(`0x70a08231000000000000000000000000${ADDRESS.slice(2).toLowerCase()}`)
	})
})

describe('revertReason', () => {
	const abi = [{ type: 'error', name: 'InsufficientBalance', inputs: [{ type: 'address', name: 'who' }, { type: 'uint256', name: 'need' }] }]

	test('reason strings, panics, custom errors, unknown selectors', () => {
		const reason = encodeErrorResult({ abi: [{ type: 'error', name: 'Error', inputs: [{ type: 'string' }] }], errorName: 'Error', args: ['Pausable: paused'] })
		expect(revertReason(abi, { message: 'execution reverted: Pausable: paused', data: reason })).toBe('Pausable: paused')
		const panic = encodeErrorResult({ abi: [{ type: 'error', name: 'Panic', inputs: [{ type: 'uint256' }] }], errorName: 'Panic', args: [0x11n] })
		expect(revertReason(abi, { message: 'execution reverted', data: panic })).toBe('Panic 0x11 (arithmetic overflow)')
		const custom = encodeErrorResult({ abi, errorName: 'InsufficientBalance', args: [ADDRESS, 1000n] })
		expect(revertReason(abi, { message: 'execution reverted', data: custom })).toBe(`InsufficientBalance(${ADDRESS}, 1,000)`)
		expect(revertReason(abi, { message: 'execution reverted', data: '0xdeadbeef' })).toBe('Reverted with error 0xdeadbeef')
	})

	test('without data: the node message', () => {
		expect(revertReason(abi, { message: 'execution reverted: not owner' })).toBe('not owner')
		expect(revertReason(abi, { message: 'execution reverted' })).toBe('Reverted without a reason')
	})
})
