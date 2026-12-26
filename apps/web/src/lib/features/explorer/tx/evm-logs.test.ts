// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, mock, test } from 'bun:test'

// The ABI of the standard calls lives beside the token registry, which needs Svelte's runes.
mock.module('$lib/tokens/tokens.svelte', () => ({ tokens: { list: [], byDenom: {}, prices: {} } }))
const { decodeLog, namedLogs, receiptLogs, unnamedTopics } = await import('./evm-logs')
import { encodeAbiParameters, keccak256, pad, toBytes } from 'viem'

const A = '0xff867e1f46c023dfc10267af765744ef7999f8f2'
const topic = (sig: string) => keccak256(toBytes(sig))

test('a token Transfer decodes here; an NFT one stays raw', () => {
	const t0 = topic('Transfer(address,address,uint256)')
	const [erc20, nft] = receiptLogs([
		{ address: A, topics: [t0, pad(A), pad(A)], data: pad('0x05'), logIndex: '0x0' },
		{ address: A, topics: [t0, pad(A), pad(A), pad('0x07')], data: '0x', logIndex: '0x1' },
	])
	expect(erc20.decoded.method_call).toBe('Transfer(address indexed from, address indexed to, uint256 value)')
	expect(erc20.decoded.parameters[2]).toEqual({ name: 'value', type: 'uint256', indexed: false, value: '5' })
	expect(nft.decoded).toBeNull()
	expect(unnamedTopics([erc20, nft])).toEqual([t0])
})

test('a signature from the database decodes when none or all of the parameters are in topics', () => {
	const sig = 'Swap(address,uint256)'
	const none = decodeLog({ topics: [topic(sig)], data: encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [A, 9n]) }, sig)
	expect(none.decoded.method_call).toBe('Swap(address, uint256)')
	expect(none.decoded.parameters.map((p) => p.value)).toEqual([expect.stringMatching(/^0xff867e1f46c023dfc10267af765744ef7999f8f2$/i), '9'])
	const all = decodeLog({ topics: [topic(sig), pad(A), pad('0x09')], data: '0x' }, sig)
	expect(all.decoded.method_call).toBe('Swap(address indexed, uint256 indexed)')
	// One in a topic, one in the data: which is which isn't known.
	expect(decodeLog({ topics: [topic(sig), pad(A)], data: pad('0x09') }, sig)).toEqual({ signature: sig })
	// Data that doesn't encode back the same (a byte too many): not decoded.
	expect(decodeLog({ topics: [topic(sig)], data: `${encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [A, 9n])}00` }, sig)).toEqual({ signature: sig })
})

test('namedLogs names only what nobody decoded', () => {
	const sig = 'Ping()'
	const logs = receiptLogs([{ address: A, topics: [topic(sig)], data: '0x', logIndex: '0x3' }])
	const [named] = namedLogs(logs, { [topic(sig)]: sig })
	expect(named.decoded.method_call).toBe('Ping()')
	expect(namedLogs(logs, {})[0]).toBe(logs[0])
})
