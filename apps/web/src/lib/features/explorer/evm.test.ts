// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { afterAll, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { blockscout, BlockscoutBehind, blockscoutPage } from './evm'

const realFetch = globalThis.fetch
let asked: string[] = []
let index: () => Response
let now = Date.UTC(2026, 11, 26, 9)
const HASH = '/transactions/0x4059'

beforeEach(() => {
	// Past every pause and everything remembered.
	setSystemTime(new Date((now += 60 * 60_000)))
	asked = []
	globalThis.fetch = async (url) => {
		const path = String(url).split('/api/v2')[1]
		asked.push(path)
		if (path === '/main-page/indexing-status') return index()
		if (path === HASH) return Response.json({ message: 'Not found' }, { status: 404 })
		return Response.json({ items: ['one'], next_page_params: null })
	}
})
afterAll(() => {
	globalThis.fetch = realFetch
	setSystemTime()
})

test('an index with every block in it is believed, and checked once', async () => {
	index = () => Response.json({ finished_indexing_blocks: true })
	expect((await blockscoutPage('/tokens/0x1/holders')).items).toEqual(['one'])
	expect(await blockscout(HASH)).toBeUndefined() // what it doesn't know is not an error
	expect(asked).toEqual(['/main-page/indexing-status', '/tokens/0x1/holders', HASH])
})

test('one that came back empty isn’t, however well it answers', async () => {
	index = () => Response.json({ finished_indexing_blocks: false, indexed_blocks_ratio: '0.00' })
	const both = await Promise.allSettled([blockscoutPage('/tokens/0x1/holders'), blockscout(HASH)])
	expect(both.map((r) => r.reason instanceof BlockscoutBehind)).toEqual([true, true])
	const before = asked.length
	await expect(blockscout('/stats')).rejects.toBeInstanceOf(BlockscoutBehind)
	expect(asked.length).toBe(before) // not asked again for a while
	expect(asked.filter((p) => p === '/main-page/indexing-status').length).toBe(1)
})

test('nor one that can’t say; it is asked again a minute later', async () => {
	index = () => new Response('404 page not found', { status: 404 })
	const failed = await blockscout('/stats').catch((err) => err)
	expect(failed).toBeInstanceOf(Error)
	expect(failed).not.toBeInstanceOf(BlockscoutBehind)
	index = () => Response.json({ finished_indexing_blocks: true })
	await expect(blockscout('/stats')).rejects.toThrow('down')
	setSystemTime(new Date(now + 61_000))
	expect(await blockscout('/stats')).toBeDefined()
})
