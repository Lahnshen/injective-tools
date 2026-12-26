// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { fmtMcap, progressLabel, safeUrl, siteOf, tokenInId } from './text'

describe('tokenInId', () => {
	test('a token address, plain or as an erc20 denom', () => {
		expect(tokenInId('0xb5D136AeA737695F122EB87Aa17b7e6C20bf12eA')).toBe('0xb5D136AeA737695F122EB87Aa17b7e6C20bf12eA')
		expect(tokenInId('erc20:0xb5D136AeA737695F122EB87Aa17b7e6C20bf12eA')).toBe('0xb5D136AeA737695F122EB87Aa17b7e6C20bf12eA')
	})
	test('launch ids and anything else are not tokens', () => {
		expect(tokenInId('runup:0')).toBeUndefined()
		expect(tokenInId('sprout:0x1333692eb905823df110762525c26f7489bb9300:10199')).toBeUndefined()
		expect(tokenInId('0x1234')).toBeUndefined()
	})
})

describe('progressLabel', () => {
	test('curve progress never reads higher than it is', () => {
		expect(progressLabel({ phase: 'curve', progressPct: 0 })).toBe('0%')
		expect(progressLabel({ phase: 'curve', progressPct: 0.004 })).toBe('<0.01%')
		expect(progressLabel({ phase: 'curve', progressPct: 9.79 })).toBe('9.79%')
		expect(progressLabel({ phase: 'curve', progressPct: 150 })).toBe('100.0%')
	})
	test('off the curve it says why', () => {
		expect(progressLabel({ phase: 'graduated', progressPct: 100 })).toBe('Graduated')
		expect(progressLabel({ phase: 'presale', progressPct: 0 })).toBe('Founding sale')
	})
})

test('safeUrl keeps https only', () => {
	expect(safeUrl('https://x.com/a')).toBe('https://x.com/a')
	expect(safeUrl('http://x.com/a')).toBeUndefined()
	expect(safeUrl('javascript:alert(1)')).toBeUndefined()
	expect(safeUrl('https://x.com/"onerror=')).toBeUndefined()
})

test('a link is named after where it goes, not after the field it came in', () => {
	expect(siteOf('https://x.com/coin')).toBe('X')
	expect(siteOf('https://www.twitter.com/coin')).toBe('X')
	expect(siteOf('https://t.me/coin')).toBe('Telegram')
	expect(siteOf('https://x.com.evil.example/coin')).toBe('x.com.evil.example')
	expect(siteOf('https://constructor/')).toBe('constructor')
})

describe('fmtMcap', () => {
	test('whole dollars, compact from a million', () => {
		expect(fmtMcap(2889.4)).toBe('$2,889')
		expect(fmtMcap(7500)).toBe('$7,500')
		expect(fmtMcap(1_240_000)).toBe('$1.24M')
		expect(fmtMcap(0.4)).toBe('<$1')
		expect(fmtMcap(undefined)).toBe('–')
	})
})
