// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { drip, spread } from './drip'

const txs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ n: to - i })) // newest first

describe('spread', () => {
	test('keeps all when there are few', () => expect(spread([1, 2, 3], 5)).toEqual([1, 2, 3]))
	test('keeps the first and the last, evenly between', () => expect(spread([0, 1, 2, 3, 4, 5, 6, 7, 8], 3)).toEqual([0, 4, 8]))
	test('one is the newest', () => expect(spread([1, 2, 3], 1)).toEqual([3]))
	test('none', () => expect(spread([1, 2], 0)).toEqual([]))
})

describe('drip', () => {
	test('only what is newer than the screen, oldest first, one every span/count', () => {
		const plan = drip(txs(1, 5), 3, 2500, 1000)
		expect(plan.map((p) => p.item.n)).toEqual([4, 5])
		expect(plan.map((p) => p.at)).toEqual([1000, 2250])
	})
	test('at most 3 a second, spread over the whole batch', () => {
		const plan = drip(txs(1, 40), 0, 2500, 0)
		expect(plan.length).toBe(7)
		expect(plan[0].item.n).toBe(1)
		expect(plan[6].item.n).toBe(40)
		const gaps = plan.slice(1).map((p, i) => p.at - plan[i].at)
		expect(gaps.every((g) => Math.abs(g - 2500 / 7) < 1e-9)).toBe(true)
		expect(plan.map((p) => p.item.n)).toEqual([...plan.map((p) => p.item.n)].sort((a, b) => a - b))
	})
	test('nothing new, nothing comes', () => expect(drip(txs(1, 5), 5, 2500, 0)).toEqual([]))
	test('a short span still lets one in', () => expect(drip(txs(1, 5), 0, 200, 0).length).toBe(1))
})
