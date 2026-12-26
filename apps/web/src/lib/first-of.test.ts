// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { firstOf } from './first-of'

const after = (ms, value) => new Promise((go) => setTimeout(() => go(value), ms))
const failing = (ms, why) => new Promise((_, no) => setTimeout(() => no(new Error(why)), ms))

test('one that answers in time is the only one asked', async () => {
	let asked = 0
	expect(await firstOf([() => (asked++, after(5, 'a')), () => (asked++, after(1, 'b'))], 40)).toBe('a')
	await after(50)
	expect(asked).toBe(1)
})

test('one that fails is followed by the next at once', async () => {
	const at = Date.now()
	expect(await firstOf([() => failing(1, 'busy'), () => after(1, 'b')], 5_000)).toBe('b')
	expect(Date.now() - at).toBeLessThan(500)
})

test('one that hangs does not hold the next up; whoever answers first counts', async () => {
	expect(await firstOf([() => after(200, 'slow'), () => after(5, 'b')], 10)).toBe('b')
	expect(await firstOf([() => after(20, 'a'), () => after(200, 'b')], 10)).toBe('a')
})

test('all failing: the last failure, once nobody is left to answer', async () => {
	await expect(firstOf([() => failing(30, 'one'), () => failing(1, 'two')], 5)).rejects.toThrow('one')
	await expect(firstOf([() => failing(1, 'one'), () => failing(1, 'two')], 50)).rejects.toThrow('two')
	await expect(firstOf([], 5)).rejects.toThrow()
})
