import { afterAll, beforeEach, expect, test } from 'bun:test'
import { invalidate } from './cache'
import { orOnChain } from './evm-holdings'

const realFetch = globalThis.fetch
let asked: string[] = []
/** What Blockscout says about its own index. */
const says = (answer: () => Response | Promise<Response>) => {
	globalThis.fetch = (async (url: string) => {
		asked.push(new URL(url).pathname)
		return answer()
	}) as unknown as typeof fetch
}
const holdings = () => orOnChain(async () => 'Blockscout', async () => 'the chain')

beforeEach(() => {
	asked = []
	invalidate('blockscout:whole-chain')
})
afterAll(() => {
	globalThis.fetch = realFetch
})

test('an index with every block in it is believed, and asked about itself only once', async () => {
	says(() => Response.json({ finished_indexing: false, finished_indexing_blocks: true, indexed_blocks_ratio: '1.00' }))
	expect([await holdings(), await holdings()]).toEqual(['Blockscout', 'Blockscout'])
	expect(asked).toEqual(['/api/v2/main-page/indexing-status'])
})

test('one that came back empty isn’t: its answer reads like a wallet without coins', async () => {
	says(() => Response.json({ finished_indexing: false, finished_indexing_blocks: false, indexed_blocks_ratio: '0.00', indexed_internal_transactions_ratio: null }))
	expect(await holdings()).toBe('the chain')
})

test('nor one that is down, busy, or says something else', async () => {
	for (const answer of [() => new Response('404 page not found', { status: 404 }), () => new Response('', { status: 429 }), () => new Response('<html>'), () => Response.json({}), () => Promise.reject(new Error('no route'))]) {
		invalidate('blockscout:whole-chain')
		says(answer)
		expect(await holdings()).toBe('the chain')
	}
})

test('when it fails at the list itself, the chain is read', async () => {
	says(() => Response.json({ finished_indexing_blocks: true }))
	const failing = () => orOnChain(() => Promise.reject(new Error('Blockscout answered 404')), async () => 'the chain')
	expect(await failing()).toBe('the chain')
})
