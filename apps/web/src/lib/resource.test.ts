// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { settled } from './resource.svelte'

test('settled: "it has nothing" isn’t "it hasn’t answered yet"', () => {
	expect(settled({ value: undefined, error: '' })).toBeUndefined()
	expect(settled({ value: null, error: '' })).toBeNull()
	expect(settled({ value: undefined, error: 'Blockscout is down.' })).toBeNull()
	expect(settled({ value: 0, error: '' })).toBe(0)
	// A value from before still stands when reading it again failed.
	expect(settled({ value: { a: 1 }, error: 'Blockscout is down.' })).toEqual({ a: 1 })
})
