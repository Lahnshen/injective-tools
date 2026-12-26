// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { repayAllAmount } from './repay'

const INJ = 10n ** 18n

describe('repayAllAmount', () => {
	test('adds a day of interest and a base unit', () => {
		// 36.5% a year: 0.1% a day.
		expect(repayAllAmount(100n * INJ, 1000n * INJ, 0.365)).toBe(100n * INJ + INJ / 10n + 1n)
	})
	test('never more than the wallet holds, never less than the debt', () => {
		expect(repayAllAmount(100n * INJ, 100n * INJ + 5n, 0.365)).toBe(100n * INJ + 5n)
		expect(repayAllAmount(100n * INJ, 100n * INJ, 0.365)).toBe(100n * INJ)
	})
	test('6-decimal dust and a 0% rate', () => {
		expect(repayAllAmount(169n, 10_000n, 0.5)).toBe(170n)
		expect(repayAllAmount(1_000_000n, 2_000_000n, 0)).toBe(1_000_001n)
	})
})
