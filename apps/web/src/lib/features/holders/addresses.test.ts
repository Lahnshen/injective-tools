// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { bech32Encode } from '../../bridge/bech32'
import { readAddresses } from './addresses'

const INJ = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const EVM = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
const OTHER = 'inj1zdj9kqnknztl2xclm5ssv25yre09f8908d4923' // a CW20 contract, 20 bytes
const LONG = bech32Encode('inj', new Uint8Array(32).fill(7))

describe('readAddresses', () => {
	test('any separators, one or several per line', () => {
		const { accounts, bad } = readAddresses(`${OTHER}, 12\n\n  "${EVM.toLowerCase()}";x\n`)
		expect(accounts.map((a) => a.injective)).toEqual([OTHER, INJ])
		expect(accounts[1].text).toBe(EVM.toLowerCase())
		expect(accounts[1].evm).toBe(EVM)
		expect(bad).toEqual([])
	})
	test('a CSV with a header: the header is skipped, other lines without an address are bad', () => {
		const { accounts, bad } = readAddresses(`address,amount,share\n${INJ},1,2\ntotal,3\ninj1nope,4`)
		expect(accounts.map((a) => a.injective)).toEqual([INJ])
		expect(bad).toEqual([
			{ line: 3, text: 'total,3' },
			{ line: 4, text: 'inj1nope,4' },
		])
	})
	test('a first line that is a bad address is reported, not taken for a header', () => {
		expect(readAddresses(`inj1wrong\n${INJ}`).bad).toEqual([{ line: 1, text: 'inj1wrong' }])
		expect(readAddresses(`12345\n${INJ}`).bad).toEqual([{ line: 1, text: '12345' }])
	})
	test('the same account twice, as inj1 and as 0x, is merged', () => {
		const pasted = readAddresses(`${INJ}\n${EVM}\n${INJ.toUpperCase()}`)
		expect(pasted.accounts.length).toBe(1)
		expect(pasted.merged).toBe(2)
	})
	test('32-byte contracts are taken, without an EVM form', () => {
		const pasted = readAddresses(LONG)
		expect(pasted.bad).toEqual([])
		expect(pasted.accounts).toEqual([{ text: LONG, injective: LONG }])
	})
	test('comments and invisible characters', () => {
		expect(readAddresses(`# list\n\u200b${INJ}\u200b`).accounts.length).toBe(1)
	})
	test('at most max', () => {
		const pasted = readAddresses(`${INJ}\n${OTHER}`, 1)
		expect(pasted.accounts.length).toBe(1)
		expect(pasted.over).toBe(1)
	})
})
