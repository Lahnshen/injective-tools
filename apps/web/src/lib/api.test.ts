// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { afterEach, expect, test } from 'bun:test'
import { againIn, apiGet, ApiError } from './api'

const realFetch = globalThis.fetch
afterEach(() => (globalThis.fetch = realFetch))

const answer = (status, body, retryAfter) => new Response(JSON.stringify(body), { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} })

test('asked too often: again after the wait the server names, not for long and not for ever', () => {
	expect(againIn(429, '2', 1)).toBeGreaterThanOrEqual(2000)
	expect(againIn(429, '2', 1)).toBeLessThanOrEqual(4000)
	expect(againIn(429, '60', 1)).toBeUndefined()
	expect(againIn(429, null, 1)).toBeUndefined()
	expect(againIn(429, '2', 4)).toBeUndefined()
	expect(againIn(503, '2', 1)).toBeUndefined()
	expect(againIn(200, null, 1)).toBeUndefined()
})

test('a request that was turned away once gets its answer', async () => {
	const answers = [answer(429, { error: 'Too many requests' }, '0.01'), answer(200, { ok: 1 })]
	globalThis.fetch = async () => answers.shift()
	// The wait has up to two seconds of chance in it.
	expect(await apiGet('/x')).toEqual({ ok: 1 })
	expect(answers).toHaveLength(0)
})

test('a long wait, and any other failure, is said at once', async () => {
	globalThis.fetch = async () => answer(429, { error: 'Too many requests from this address. Try again in 30 s.' }, '30')
	const err = await apiGet('/x').catch((e) => e)
	expect(err).toBeInstanceOf(ApiError)
	expect([err.status, err.message]).toEqual([429, 'Too many requests from this address. Try again in 30 s.'])
	globalThis.fetch = async () => answer(502, { error: 'The node is down.' }, '1')
	expect((await apiGet('/x').catch((e) => e)).message).toBe('The node is down.')
})
