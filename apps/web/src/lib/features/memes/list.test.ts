// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { biggest, changes, moved, topTenShare, tradedToday, tradedTodayLeaders, tradeWords } from './list'

const NOW = Date.parse('2026-12-25T12:00:00Z')
const coin = (id: string, more = {}) => ({ id, symbol: id.toUpperCase(), ...more })

describe('leaders', () => {
	test('biggest: by market cap, none with a warning or without a market cap, once each', () => {
		const items = [
			coin('a', { mcapUsd: 10 }),
			coin('fake', { mcapUsd: 1e6, warning: { kind: 'fake', text: '' } }),
			coin('copy', { mcapUsd: 1e5, warning: { kind: 'copy', text: '' } }),
			coin('b', { mcapUsd: 30 }),
			coin('b', { mcapUsd: 30 }),
			coin('none'),
			coin('zero', { mcapUsd: 0 }),
			coin('c', { mcapUsd: 20 }),
		]
		expect(biggest(items, 5).map((l) => l.id)).toEqual(['b', 'c', 'a'])
		expect(biggest(items, 2).map((l) => l.id)).toEqual(['b', 'c'])
	})

	test('traded today: within 24 h only, most volume first, then market cap', () => {
		const items = [
			coin('old', { mcapUsd: 99, lastTradeAt: '2026-12-24T11:59:00Z', volume24hUsd: 0 }),
			coin('quiet', { mcapUsd: 50, lastTradeAt: '2026-12-25T11:00:00Z' }),
			coin('busy', { mcapUsd: 5, lastTradeAt: '2026-12-25T09:00:00Z', volume24hUsd: 120 }),
			coin('big', { mcapUsd: 80, lastTradeAt: '2026-12-25T10:00:00Z' }),
			coin('never', { mcapUsd: 70 }),
		]
		expect(tradedTodayLeaders(items, NOW).map((l) => l.id)).toEqual(['busy', 'big', 'quiet'])
		expect(tradedToday({ lastTradeAt: 'nonsense' }, NOW)).toBe(false)
	})
})

describe('what changed', () => {
	test('a market cap moves only past a hundredth of a percent', () => {
		expect(moved(100, 101)).toBe('up')
		expect(moved(100, 99)).toBe('down')
		expect(moved(100, 100.005)).toBeUndefined()
		expect(moved(undefined, 5)).toBeUndefined()
	})

	test('new coins and moved ones, nothing on the first read', () => {
		const before = [coin('a', { mcapUsd: 10 }), coin('b', { mcapUsd: 10 })]
		const after = [coin('n', { mcapUsd: 1 }), coin('a', { mcapUsd: 12 }), coin('b', { mcapUsd: 10 })]
		const c = changes(before, after)
		expect([...c.fresh]).toEqual(['n'])
		expect([...c.moves]).toEqual([['a', 'up']])
		expect(changes(undefined, after).fresh.size).toBe(0)
	})
})

test('top ten share leaves out the curve and the pool', () => {
	const holders = [
		{ address: '0x1', share: 0.8, amount: '', tag: 'curve' },
		{ address: '0x2', share: 0.1, amount: '', tag: 'pool' },
		...Array.from({ length: 12 }, (_, i) => ({ address: `0x${i + 3}`, share: (12 - i) / 1000, amount: '' })),
	]
	// 12 + 11 + … + 3 thousandths.
	expect(topTenShare(holders)).toBeCloseTo(0.075, 10)
	expect(topTenShare([holders[0]])).toBeUndefined()
})

test('a ticker line', () => {
	expect(tradeWords({ side: 'buy', quoteAmount: '0.5', quoteSymbol: 'INJ', coin: { symbol: 'NINJA' } }, (v) => v)).toEqual({ verb: 'bought', what: '0.5 INJ of NINJA' })
	expect(tradeWords({ side: 'sell', quoteAmount: '2', quoteSymbol: 'USDC', coin: { symbol: 'X' } }, (v) => v).verb).toBe('sold')
})
