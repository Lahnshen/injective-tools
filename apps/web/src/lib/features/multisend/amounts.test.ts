// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { baseUnits, fromBaseUnits, fromExponent, readAmount } from './amounts'

describe('readAmount', () => {
	test('plain decimals, with _ and spaces dropped', () => {
		for (const [text, amount] of [
			['1', '1'],
			['1_000.25', '1000.25'],
			[' 1 000 000 ', '1000000'],
			['.5', '.5'],
			['7.', '7.'],
			['0.000000000000000001', '0.000000000000000001'],
		])
			expect(readAmount(text)).toEqual({ amount })
	})

	test('thousands commas and a decimal comma', () => {
		expect(readAmount('1,000.5')).toEqual({ amount: '1000.5' })
		expect(readAmount('12,345,678.25')).toEqual({ amount: '12345678.25' })
		expect(readAmount('1,000,000')).toEqual({ amount: '1000000' })
		expect(readAmount('1000,5')).toEqual({ amount: '1000.5' })
		expect(readAmount('12,5')).toEqual({ amount: '12.5' })
		expect(readAmount('0,125')).toEqual({ amount: '0.125' })
	})

	test('"1,000" could be a thousand or one: the user says which', () => {
		expect(readAmount('1,000')).toEqual({ error: 'Use 1000 or 1.000' })
		expect(readAmount('250,500')).toEqual({ error: 'Use 250500 or 250.500' })
	})

	test('no signs, exponents, mixed separators or other text', () => {
		for (const text of ['-5', '+5', '1e5', '1.2.3', '$5', 'ten', '0x10', '.', '1.000,5', '1,5.0', '1,00.5', ',5', ''])
			expect(readAmount(text)).toEqual({ error: 'Invalid amount' })
	})
})

describe('fromExponent', () => {
	test('written out in full', () => {
		for (const [text, amount] of [
			['7.58E+18', '7580000000000000000'],
			['1e3', '1000'],
			['1.25e1', '12.5'],
			['5E-3', '0.005'],
			['12.5e-1', '1.25'],
			['0.5e1', '5'],
		])
			expect(fromExponent(text)).toBe(amount)
	})

	test('anything else is left to readAmount', () => {
		for (const text of ['7.58', '1000', 'e5', '-1e5', '1e', '1e999', '0x1e5', '']) expect(fromExponent(text)).toBeUndefined()
	})
})

describe('baseUnits', () => {
	test('certain: more tokens than any token has', () => {
		expect(baseUnits(['7580000000000000000'], 18)).toBe('certain')
		expect(baseUnits(['560000000000000000', '9670000000000000000'], 18)).toBe('certain')
		// 1.7e15 USDT, the way a 6-decimal token's list would have to look.
		expect(baseUnits(['1700000000000000'], 6)).toBe('certain')
	})

	test('possible: either reading makes sense', () => {
		expect(baseUnits(['5000000', '12500000'], 6)).toBe('possible')
		expect(baseUnits(['1000000'], 6)).toBe('possible')
	})

	test('no: ordinary amounts, fractions, dust, and tokens without decimals', () => {
		expect(baseUnits(['100', '250'], 6)).toBeUndefined()
		expect(baseUnits(['7580000000000000000', '7.58'], 18)).toBeUndefined()
		expect(baseUnits(['7580000000000000000', '5'], 18)).toBeUndefined()
		expect(baseUnits(['1000000000000000000000'], 0)).toBeUndefined()
		expect(baseUnits([], 18)).toBeUndefined()
	})

	test('zeros and unreadable amounts are left out', () => {
		expect(baseUnits(['7580000000000000000', '0', 'abc', ''], 18)).toBe('certain')
		expect(baseUnits(['0', 'abc'], 18)).toBeUndefined()
	})
})

describe('fromBaseUnits', () => {
	test('exact, and only for whole numbers', () => {
		expect(fromBaseUnits('7580000000000000000', 18)).toBe('7.58')
		expect(fromBaseUnits('7580000000000000001', 18)).toBe('7.580000000000000001')
		expect(fromBaseUnits('7,580,000', 6)).toBe('7.58')
		expect(fromBaseUnits('7.58', 18)).toBe('7.58')
		expect(fromBaseUnits('abc', 18)).toBe('abc')
	})
})
