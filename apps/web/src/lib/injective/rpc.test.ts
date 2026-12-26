// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { afterEach, describe, expect, test } from 'bun:test'
import { EvmRevert, evmCall, lcd } from './rpc'

const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, timeout: AbortSignal.timeout }
// No waiting between tries.
globalThis.setTimeout = (fn, _ms, ...rest) => real.setTimeout(fn, 0, ...rest)
afterEach(() => {
	globalThis.fetch = real.fetch
	AbortSignal.timeout = real.timeout
})

/** Answers each request with the next of `answers` (the last one from then on); counts them. */
function serve(...answers) {
	const calls = { n: 0 }
	globalThis.fetch = async (_url, init) => {
		const answer = answers[Math.min(calls.n++, answers.length - 1)]
		if (answer instanceof Error) throw answer
		if (answer === 'hang') return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
		return new Response(typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]), { status: answer[0] })
	}
	return calls
}

describe('lcd', () => {
	test('a busy node is asked again', async () => {
		const calls = serve([503, '<html>'], [429, { message: 'slow down' }], [200, { ok: 1 }])
		expect(await lcd('/x')).toEqual({ ok: 1 })
		expect(calls.n).toBe(3)
	})
	test('it gives up after three tries', async () => {
		const calls = serve([502, '<html>'])
		await expect(lcd('/x')).rejects.toThrow('The Injective node answered 502.')
		expect(calls.n).toBe(3)
	})
	test("the node's own no is final", async () => {
		const calls = serve([404, { message: 'proposal 9999 doesn’t exist' }])
		await expect(lcd('/x')).rejects.toThrow('proposal 9999 doesn’t exist')
		expect(calls.n).toBe(1)
	})
	test('a failed connection is tried again', async () => {
		const calls = serve(new TypeError('Failed to fetch'), [200, { ok: 1 }])
		expect(await lcd('/x')).toEqual({ ok: 1 })
		expect(calls.n).toBe(2)
	})
	test('a node that hangs is given up after two tries', async () => {
		AbortSignal.timeout = () => real.timeout.call(AbortSignal, 5)
		const calls = serve('hang')
		await expect(lcd('/x')).rejects.toThrow('The Injective node took too long to answer.')
		expect(calls.n).toBe(2)
	})
	test("the caller's abort ends it at once", async () => {
		const calls = serve('hang')
		const controller = new AbortController()
		const read = lcd('/x', { signal: controller.signal })
		controller.abort()
		await expect(read).rejects.toMatchObject({ name: 'AbortError' })
		expect(calls.n).toBe(1)
	})
})

describe('evmCall', () => {
	test('a node behind its peers is asked again', async () => {
		const calls = serve([200, { error: { code: -32000, message: 'header not found' } }], [200, { result: '0x01' }])
		expect(await evmCall('0x0', '0x')).toBe('0x01')
		expect(calls.n).toBe(2)
	})
	test('a revert is an answer', async () => {
		const calls = serve([200, { error: { code: 3, message: 'execution reverted: no', data: '0xdeadbeef' } }])
		await expect(evmCall('0x0', '0x')).rejects.toThrow(EvmRevert)
		expect(calls.n).toBe(1)
	})
})
