import { expect, test } from 'bun:test'
import { batcher } from './batch'

test('keys asked together go in one call, in chunks, and a failed chunk fails only its keys', async () => {
	const calls: string[][] = []
	const get = batcher(async (keys: string[]) => {
		calls.push(keys)
		if (keys.includes('bad')) throw new Error('down')
		return new Map(keys.map((k) => [k, k.toUpperCase()]))
	}, 2)
	const results = await Promise.allSettled(['a', 'b', 'a', 'bad', 'c'].map(get))
	expect(calls).toEqual([['a', 'b'], ['bad', 'c']])
	expect(results.map((r) => (r.status === 'fulfilled' ? r.value : 'failed'))).toEqual(['A', 'B', 'A', 'failed', 'failed'])
	expect(await get('d')).toBe('D')
	expect(calls.length).toBe(3)
})
