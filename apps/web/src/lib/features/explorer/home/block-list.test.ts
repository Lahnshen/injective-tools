// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { blockTime, consensusHex, fromHeader, fromList, fromMeta, mergeBlocks, missingRange, peakPerSecond } from './block-list'

describe('blocks from the socket and the list', () => {
	test('a header, its nanoseconds cut', () => {
		expect(fromHeader({ height: '197551488', time: '2026-12-25T12:08:54.076759798Z', proposer_address: '6087607e1e' })).toEqual({
			height: 197551488,
			time: Date.UTC(2026, 11, 25, 12, 8, 54, 76),
			proposer: '6087607E1E',
		})
		expect(fromHeader({ height: 'x', time: '2026-12-25T12:08:54Z', proposer_address: '' })).toBeUndefined()
	})
	test('the node’s list: a header with its count', () => {
		const header = { height: '7', time: '2026-12-25T12:08:54Z', proposer_address: 'ab' }
		expect(fromMeta({ header, num_txs: '15' })).toEqual({ height: 7, time: Date.UTC(2026, 11, 25, 12, 8, 54), proposer: 'AB', txs: 15 })
		expect(fromMeta({ header, num_txs: '' })?.txs).toBe(0)
		expect(fromMeta({ header, num_txs: 'x' })).not.toHaveProperty('txs')
		expect(fromMeta({ header: { ...header, height: '' }, num_txs: '1' })).toBeUndefined()
	})
	test('a list block, its proposer as the socket writes it', () => {
		const b = fromList({ height: 5, proposer: 'injvalcons19qxz8w4yklyu6mu63gw4k55mt7hx904nj63zz9', moniker: 'Kiln', block_hash: '', num_txs: 15, block_unix_timestamp: 9 })
		expect(b).toEqual({ height: 5, time: 9, proposer: '280C23BAA4B7C9CD6F9A8A1D5B529B5FAE62BEB3', txs: 15, moniker: 'Kiln' })
		expect(consensusHex('nonsense')).toBe('')
	})
	test('merged by height: the count comes later, nothing is erased, oldest first, the newest kept', () => {
		const socket = [
			{ height: 3, time: 3000, proposer: 'AA' },
			{ height: 4, time: 4000, proposer: 'BB' },
		]
		const list = [{ height: 3, time: 3001, proposer: 'AA', txs: 7, moniker: 'Alpha' }]
		const merged = mergeBlocks(socket, list, 10)
		expect(merged).toEqual([
			{ height: 3, time: 3001, proposer: 'AA', txs: 7, moniker: 'Alpha' },
			{ height: 4, time: 4000, proposer: 'BB' },
		])
		// The socket's same block again doesn't take the count away.
		expect(mergeBlocks(merged, [{ height: 3, time: 3000, proposer: 'AA' }], 10)[0].txs).toBe(7)
		// A new block from a proposer named before gets the name at once.
		expect(mergeBlocks(merged, [{ height: 9, time: 9000, proposer: 'AA' }], 10).at(-1)?.moniker).toBe('Alpha')
		// So does one whose proposer the page knows from elsewhere, and those already there.
		expect(mergeBlocks(merged, [{ height: 9, time: 9000, proposer: 'CC' }], 10, new Map([['CC', 'Gamma'], ['BB', 'Beta']])).map((b) => b.moniker)).toEqual(['Alpha', 'Beta', 'Gamma'])
		// Out of order in, in order out; only the newest max stay.
		expect(mergeBlocks(merged, [{ height: 1, time: 1, proposer: '' }, { height: 6, time: 6, proposer: '' }], 3).map((b) => b.height)).toEqual([3, 4, 6])
	})
	test('what to ask the node for: missing counts and blocks nobody told of, the newest first', () => {
		const known = (...heights) => heights.map((height) => ({ height, time: height, proposer: '', txs: 1 }))
		expect(missingRange(known(1, 2, 3), 20)).toBeUndefined()
		expect(missingRange([], 20)).toBeUndefined()
		// The socket's newest has no count yet, and 4 and 5 were made before it opened.
		expect(missingRange([...known(1, 2, 3), { height: 6, time: 6, proposer: '' }], 20)).toEqual([1, 6])
		expect(missingRange(known(1, 2, 3, 6), 2)).toEqual([4, 5])
		// Never more than a page, never before the oldest known.
		expect(missingRange(known(10, 100), 20)).toEqual([80, 99])
	})
	test('block time over the last ones', () => {
		const blocks = Array.from({ length: 150 }, (_, i) => ({ height: i, time: i < 50 ? i * 2000 : 100_000 + (i - 50) * 600, proposer: '' }))
		expect(blockTime(blocks)).toBeCloseTo(0.6)
		expect(blockTime(blocks.slice(0, 1))).toBeUndefined()
	})
	test('the busiest second of the last minute', () => {
		const now = 100_000
		const blocks = [
			{ height: 1, time: 30_000, proposer: '', txs: 500 }, // over a minute ago
			{ height: 2, time: 90_100, proposer: '', txs: 20 },
			{ height: 3, time: 90_700, proposer: '', txs: 15 },
			{ height: 4, time: 91_300, proposer: '', txs: 10 },
			{ height: 5, time: 99_000, proposer: '' }, // no count yet
		]
		expect(peakPerSecond(blocks, now)).toBe(35)
		expect(peakPerSecond(blocks.slice(4), now)).toBeUndefined()
	})
})
