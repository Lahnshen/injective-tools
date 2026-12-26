// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { fmtAmount, fmtRaw, fmtShare, fmtSmall, toBase, toHuman } from './format'

describe('toHuman / toBase', () => {
	test('round-trip at 0, 6 and 18 decimals', () => {
		expect(toHuman(1_234_567n, 6)).toBe('1.234567')
		expect(toBase('1.234567', 6)).toBe(1_234_567n)
		expect(toHuman(5n, 0)).toBe('5')
		expect(toBase('5', 0)).toBe(5n)
		expect(toHuman(1n, 18)).toBe('0.000000000000000001')
		expect(toBase('0.000000000000000001', 18)).toBe(1n)
	})
	test('huge amounts stay exact', () => {
		const raw = 123_456_789_012_345_678_901_234_567_890n
		expect(toBase(toHuman(raw, 18), 18)).toBe(raw)
	})
	test('extra decimals are cut, never rounded up', () => {
		expect(toBase('0.1234569', 6)).toBe(123_456n)
	})
	test('rejects what is not a plain decimal', () => {
		for (const text of ['', '.', '-1', '1e5', 'abc', '1.2.3']) expect(toBase(text, 6)).toBeUndefined()
	})
	test('a comma is a thousands separator, or an error: never dropped', () => {
		expect(toBase('1,234,567.5', 6)).toBe(1_234_567_500_000n)
		for (const text of ['1,5', '1,23', '1234,567', '1,2345', '0.1,000']) expect(toBase(text, 6)).toBeUndefined()
	})
})

describe('fmtAmount', () => {
	test('never shows more than there is', () => {
		expect(fmtAmount('0.99999')).toBe('0.9999')
		expect(fmtAmount('1.99999')).toBe('1.9999')
		expect(fmtAmount('1999.999')).toBe('1,999.99')
		expect(fmtRaw(999_999_999n, 6)).toBe('999.9999')
		expect(fmtAmount('1999999999')).toBe('1.99B')
	})
	test('dust', () => {
		expect(fmtSmall('0.0000000956')).toBe('0.000000095')
		expect(fmtAmount('0.000000001')).toBe('<0.00000001')
		expect(fmtAmount(0)).toBe('0')
		expect(fmtAmount(undefined)).toBe('–')
	})
})

describe('fmtShare', () => {
	test('whole percents, one decimal for the small and the nearly whole', () => {
		expect(fmtShare(0.541)).toBe('54%')
		expect(fmtShare(0.094)).toBe('9.4%')
		expect(fmtShare(0.997)).toBe('99.7%')
	})
	test('never 0% for something, nor 100% for not all of it', () => {
		expect(fmtShare(0.0004)).toBe('<0.1%')
		expect(fmtShare(0.99996)).toBe('99.9%')
		expect(fmtShare(0)).toBe('0%')
		expect(fmtShare(1)).toBe('100%')
		expect(fmtShare(undefined)).toBe('–')
	})
})
