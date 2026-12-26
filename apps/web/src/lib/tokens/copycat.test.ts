// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

const token = (denom: string, symbol: string, extra = {}) => ({ denom, symbol, name: symbol, decimals: 18, kind: 'other', verified: false, sources: [], ...extra })
const tokens = {
	list: [
		token('inj', 'INJ', { verified: true }),
		token('peggy0xdAC1', 'USDT', { verified: true, erc20: '0x88f7F2b685F9692caf8c478f5BADF09eE9B1Cc13' }),
		token('factory/adapter/inj1cw', 'nWETH', { verified: true, cw20: 'inj1cw' }),
	],
}
mock.module('./tokens.svelte', () => ({ tokens }))
const { asRead, copycat } = await import('./copycat')

describe('asRead', () => {
	test('drops what draws nothing, accents and case', () => {
		expect(asRead('U\u200bS\u202eDT ')).toBe('USDT')
		expect(asRead('ÍNJ')).toBe('INJ')
		expect(asRead('$inj')).toBe('INJ')
		expect(asRead('ＵＳＤＴ')).toBe('USDT')
	})
	test('reads look-alike letters as Latin ones', () => {
		expect(asRead('UЅDТ')).toBe('USDT') // Cyrillic Ѕ and Т
		expect(asRead('ΙΝJ')).toBe('INJ') // Greek Ι and Ν
		expect(asRead('USD₮')).toBe('USDT')
	})
	test('leaves other letters and digits alone', () => {
		expect(asRead('帆帆')).toBe('帆帆')
		expect(asRead('1INCH')).toBe('1INCH')
	})
})

describe('copycat', () => {
	test('an unlisted token with a listed symbol, however it is written', () => {
		for (const s of ['INJ', 'inj', 'lNJ', 'IΝJ', 'USD\u200bT', 'usdt ']) expect([s, copycat(token('erc20:0x1', s))]).toEqual([s, true])
	})
	test('not a listed token, another symbol, or no symbol', () => {
		expect(copycat(tokens.list[0])).toBe(false)
		expect(copycat(token('erc20:0x1', 'NINJ'))).toBe(false)
		expect(copycat(token('erc20:0x1', ''))).toBe(false)
		expect(copycat(token('erc20:0x1', '\u200b'))).toBe(false)
	})
	test('not another form of the listed token', () => {
		expect(copycat(token('cw20:inj1cw', 'nWETH', { cw20: 'inj1cw' }))).toBe(false)
		expect(copycat(token('erc20:0x88f7', 'USDT', { erc20: '0x88F7f2b685f9692caf8c478f5badf09ee9b1cc13' }))).toBe(false)
	})
	test('follows the registry', () => {
		expect(copycat(token('erc20:0x1', 'NEW'))).toBe(false)
		tokens.list = [...tokens.list, token('ibc/1', 'NEW', { verified: true })]
		expect(copycat(token('erc20:0x1', 'NEW'))).toBe(true)
	})
})
