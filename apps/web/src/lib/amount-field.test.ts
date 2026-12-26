// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { typedAmount } from './amount-field'

/** What the field holds after `value` ends up in it, by typing or by pasting. */
const field = (value, inputType, decimals, before) => {
	const currentTarget = { value }
	const amount = typedAmount({ currentTarget, inputType }, decimals, before)
	// The field always shows what's counted.
	expect(currentTarget.value).toBe(amount)
	return amount
}
const typed = (value, decimals = 6, before = 'before') => field(value, 'insertText', decimals, before)
const pasted = (value, decimals = 6, before = 'before') => field(value, 'insertFromPaste', decimals, before)

describe('typing', () => {
	test('digits and one point; a comma is a point', () => {
		for (const text of ['', '1', '1.', '.5', '1.25', '0.000001']) expect(typed(text)).toBe(text)
		expect(typed('1,')).toBe('1.')
		expect(typed('1,5')).toBe('1.5')
	})

	test('anything else is undone', () => {
		for (const text of ['1.2.3', '1,000,000', 'a', '-1', '1e5', '1 000', '0.0000001']) expect(typed(text)).toBe('before')
	})
})

describe('pasting', () => {
	test('commas between groups of three are thousands', () => {
		expect(pasted('1,000')).toBe('1000')
		expect(pasted('1,234,567.89')).toBe('1234567.89')
		expect(pasted(' $1,234.5 ')).toBe('1234.5')
		expect(pasted('1,5')).toBe('1.5')
		expect(pasted('1,0000')).toBe('1.0000')
	})

	test('decimals that do not fit are cut off', () => {
		expect(pasted('1.23456789')).toBe('1.234567')
		expect(pasted('1,23456789')).toBe('1.234567')
		expect(pasted('12.9', 0)).toBe('12')
	})

	test('what is no amount is undone', () => {
		for (const text of ['hello', '1.234.567', 'inj1abc', '-5']) expect(pasted(text)).toBe('before')
	})
})
