// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { beforeEach, describe, expect, mock, test } from 'bun:test'

/** What each pretend venue answers. */
let venue
const never = () => new Promise(() => {})
mock.module('$lib/injective/tx', () => ({ sendEvmTx: never }))
mock.module('./choice', () => ({ quoteChoice: (req) => venue.choice(req) }))
mock.module('./helix', () => ({ quoteHelix: (req) => venue.helix(req) }))
mock.module('./spot', () => ({ quoteSpot: (req) => venue.spot(req) }))
mock.module('./clmm', () => ({ quoteClmm: (req) => venue.clmm(req) }))
mock.module('./curve', () => ({ quoteCurve: (req) => venue.curve(req) }))
const { Refused } = await import('./choice-vet')
const { quoteAll, toSign } = await import('./quotes')

// The wait for the others passes at once.
const { setTimeout: later } = globalThis
globalThis.setTimeout = (fn, _ms, ...rest) => later(fn, 5, ...rest)
console.warn = () => {}

const none = async () => null
const pays = (id, amountOut, more) => async () => ({ venue: id, amountOut, needsEvm: false, ...more })
const token = (denom) => ({ denom, symbol: denom, decimals: 6 })
const request = { from: token('inj'), to: token('erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'), amountIn: 1n, slippageBps: 50 }

beforeEach(() => (venue = { choice: none, helix: none, spot: none, clmm: none, curve: none }))

describe('quoteAll', () => {
	test('the best first; a venue without a route is left out', async () => {
		venue.choice = pays('choice', 10n)
		venue.spot = pays('spot', 12n)
		const { quotes, failed } = await quoteAll(request)
		expect(quotes.map((q) => q.venue)).toEqual(['spot', 'choice'])
		expect(failed).toEqual([])
	})
	test('a venue that hangs is named, and the others are shown', async () => {
		venue.choice = never
		venue.helix = pays('helix', 10n)
		const { quotes, failed } = await quoteAll(request)
		expect(quotes.map((q) => q.venue)).toEqual(['helix'])
		expect(failed).toEqual(['Choice'])
	})
	test("a route this wallet can't take doesn't end the wait", async () => {
		venue.choice = pays('choice', 10n, { needsEvm: true })
		venue.helix = () => new Promise((resolve) => later(() => resolve({ venue: 'helix', amountOut: 9n, needsEvm: false }), 40))
		const { quotes } = await quoteAll({ ...request, account: { injective: 'inj1', evm: '0x', canEvm: false } })
		expect(quotes.map((q) => q.venue)).toEqual(['choice', 'helix'])
	})
	test('a refused answer and a failed one are told apart', async () => {
		venue.choice = () => Promise.reject(new Refused('Choice set a minimum outside your slippage setting.'))
		venue.spot = () => Promise.reject(new Error('429'))
		const { quotes, refused, failed } = await quoteAll(request)
		expect(quotes).toEqual([])
		expect(refused).toEqual([{ venue: 'choice', name: 'Choice', reason: 'Choice set a minimum outside your slippage setting.' }])
		expect(failed).toEqual(['Helix spot market'])
	})
})

describe('toSign', () => {
	const now = 1_000_000
	const shown = { venue: 'choice', amountIn: 100n, amountOut: 1000n, minOut: 995n, signable: true, at: now - 12_000 }
	const fresh = (amountOut, more) => ({ ...shown, amountOut, minOut: (amountOut * 995n) / 1000n, at: now, ...more })

	test('the fresh one when it promises as much or more', () => {
		const [same, better] = [fresh(1000n), fresh(1010n)]
		expect(toSign(shown, same, now)).toBe(same)
		expect(toSign(shown, better, now)).toBe(better)
	})
	test('the one shown, with its minimum, when the price fell but still pays that', () => {
		expect(toSign(shown, fresh(999n), now)).toBe(shown)
		expect(toSign(shown, fresh(995n), now)).toBe(shown)
	})
	test('neither when the price no longer pays the minimum shown', () => {
		expect(toSign(shown, fresh(994n), now)).toBeUndefined()
	})
	test("the one shown isn't signed when it's old, carries no transaction, or the route now spends another amount", () => {
		expect(toSign({ ...shown, at: now - 60_000 }, fresh(999n), now)).toBeUndefined()
		expect(toSign({ ...shown, signable: false }, fresh(999n), now)).toBeUndefined()
		expect(toSign(shown, fresh(999n, { amountIn: 90n }), now)).toBeUndefined()
	})
})
