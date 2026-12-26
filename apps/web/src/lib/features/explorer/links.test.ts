// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { height, searchPath, txHash, when } from './links'

const HASH = '551c87de6b069b7ca95b373d7481e41ba5caf7983a1c9104766441293d93044a'
const INJ = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const EVM = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'

describe('search', () => {
	test('a hash with or without 0x, in either case, opens the transaction', () => {
		for (const text of [HASH, `0x${HASH}`, HASH.toUpperCase(), `0x${HASH.toUpperCase()}`, `  0x${HASH}  `]) expect(searchPath(text)).toBe(`/explorer/tx/0x${HASH}`)
		expect(txHash(`0X${HASH}`)).toBe(`0x${HASH}`)
	})
	test('a block height opens the block; 0 and nonsense open nothing', () => {
		expect(searchPath(' 197419734 ')).toBe('/explorer/block/197419734')
		expect(searchPath('0')).toBeUndefined()
		expect(searchPath('hello')).toBeUndefined()
		expect(searchPath(`0x${HASH.slice(2)}`)).toBeUndefined() // 31 bytes
	})
	test('addresses in every form open the address page', () => {
		expect(searchPath(INJ)).toBe(`/explorer/address/${INJ}`)
		expect(searchPath(INJ.toUpperCase())).toBe(`/explorer/address/${INJ}`)
		expect(searchPath(EVM)).toBe(`/explorer/address/${EVM}`)
		expect(searchPath(EVM.toLowerCase())).toBe(`/explorer/address/${EVM.toLowerCase()}`)
		expect(searchPath(`0X${EVM.slice(2)}`)).toBe(`/explorer/address/${EVM}`)
		expect(searchPath('injvaloper1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq')).toBeUndefined() // bad checksum
		expect(searchPath(`${INJ.slice(0, -1)}x`)).toBeUndefined()
	})
})

describe('times and heights', () => {
	const now = Date.UTC(2026, 11, 24, 19, 38)
	test('when: the time and how long ago, one value', () => {
		expect(when(now - 60_000, now)).toMatch(/^Dec 2[45], \d\d:\d\d, 1m ago$/)
		expect(when(Date.UTC(2025, 5, 1, 12), now)).toMatch(/^Jun 1, 2025, \d\d:\d\d, 1y ago$/)
	})
	test('height', () => expect(height(197419734)).toBe('197,419,734'))
})
