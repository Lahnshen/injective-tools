// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { countAt, nextCount } from './count'

describe('the count of all transactions', () => {
	test('starts at the first answer and climbs at the pace toward the next', () => {
		const c = nextCount(undefined, 1000, 20, 0, 2500)
		expect(countAt(c, 0)).toBe(1000)
		expect(countAt(c, 1000)).toBe(1020)
		expect(countAt(c, 2500)).toBe(1050)
	})
	test('never goes backwards when an answer is behind what is shown', () => {
		const a = nextCount(undefined, 1000, 20, 0, 2500)
		const b = nextCount(a, 1010, 20, 2500, 2500) // shown 1050, the chain says 1010
		expect(countAt(b, 2500)).toBe(1050)
		expect(countAt(b, 5000)).toBeGreaterThanOrEqual(1050)
		expect(countAt(b, 5000)).toBe(1060) // toward 1010 + 50: it waits instead of falling back
	})
	test('catches up smoothly when a little behind', () => {
		const a = nextCount(undefined, 1000, 20, 0, 2500)
		const b = nextCount(a, 1100, 20, 2500, 2500) // shown 1050
		expect(countAt(b, 2500)).toBe(1050)
		expect(countAt(b, 5000)).toBe(1150)
	})
	test('jumps when far behind (a tab back after a while)', () => {
		const a = nextCount(undefined, 1000, 20, 0, 2500)
		expect(countAt(nextCount(a, 5000, 20, 3000, 2500), 3000)).toBe(5000)
	})
	test('stops climbing when answers stop', () => {
		const c = nextCount(undefined, 1000, 20, 0, 2500)
		expect(countAt(c, 60_000)).toBe(countAt(c, 5000))
	})
	test('a whole number, before its start too', () => {
		const c = nextCount(undefined, 1000, 3.3, 0, 2500)
		expect(Number.isInteger(countAt(c, 777))).toBe(true)
		expect(countAt(c, -5)).toBe(1000)
	})
})
