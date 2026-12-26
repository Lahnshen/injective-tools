import { describe, expect, test } from 'bun:test'
import { answer, merge } from './live'
import type { LiveKind, LiveTx } from './types'

const tx = (n: number, time: number, kind: LiveKind = 'oracle'): LiveTx => ({ hash: `0x${n}`, n, height: n, time, kind, label: 'x' })
const NOW = 1_000_000_000

describe('merge', () => {
	test('adds only what is new, newest first, and drops what is older than 5 minutes', () => {
		const kept = [tx(5, NOW - 1000), tx(4, NOW - 400_000)]
		const merged = merge(kept, [tx(7, NOW), tx(5, NOW - 1000), tx(6, NOW - 500)], NOW)
		expect(merged.map((t) => t.n)).toEqual([7, 6, 5])
	})

	test('keeps at most 3,000', () => {
		const listed = Array.from({ length: 3100 }, (_, i) => tx(i, NOW))
		expect(merge([], listed, NOW)).toHaveLength(3000)
		expect(merge([], listed, NOW)[0]!.n).toBe(3099)
	})
})

describe('answer', () => {
	const list = [tx(200, NOW, 'perps'), tx(150, NOW - 20_000, 'spot'), tx(100, NOW - 40_000, 'perps'), tx(10, NOW - 90_000, 'oracle')]

	test('rate from the running numbers over the last 60 s; mix and span over everything', () => {
		const a = answer(list)
		expect(a.perSecond).toBe(2.5)
		expect(a.mix).toEqual([
			{ kind: 'perps', count: 2 },
			{ kind: 'spot', count: 1 },
			{ kind: 'oracle', count: 1 },
		])
		expect(a.seen).toEqual({ txs: 4, seconds: 90 })
		expect(a.total).toBe(200)
	})

	test('?kind= picks the transactions, not the mix', () => {
		const a = answer(list, 'perps')
		expect(a.txs.map((t) => t.n)).toEqual([200, 100])
		expect(a.mix).toHaveLength(3)
	})

	test('empty', () => {
		expect(answer([])).toEqual({ txs: [], perSecond: 0, mix: [], seen: { txs: 0, seconds: 0 }, total: 0 })
	})
})
