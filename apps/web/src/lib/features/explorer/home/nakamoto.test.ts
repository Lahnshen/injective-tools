// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { nakamoto } from './nakamoto'

describe('the Nakamoto number', () => {
	test('the fewest largest holding more than a third', () => {
		expect(nakamoto([10, 10, 10, 10, 10, 10])).toBe(3) // 2 hold exactly a third: not enough
		expect(nakamoto([50, 10, 10, 10, 10, 10])).toBe(1)
		expect(nakamoto([5, 30, 10, 20, 35])).toBe(1) // 35 of 100
		expect(nakamoto([30, 5, 32, 10, 20])).toBe(2) // 32 of 97 is not a third; order doesn't matter
	})
	test('none', () => {
		expect(nakamoto([])).toBe(0)
		expect(nakamoto([0, 0])).toBe(0)
	})
})
