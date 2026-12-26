import { describe, expect, test } from 'bun:test'
import { WINDOW, windowsAfter, windowsBelow, type Log } from './log-index'
import { line } from './runup'
import { parseTraded } from './runup-trades'

describe('windowsBelow', () => {
	test('goes back from the top in windows that touch, and stops at the first block', () => {
		const first = 1_000
		const top = first + 2 * WINDOW + 10
		expect(windowsBelow(top, first, 8)).toEqual([
			[top - WINDOW + 1, top],
			[top - 2 * WINDOW + 1, top - WINDOW],
			[first, top - 2 * WINDOW],
		])
	})
	test('reads at most as many as asked, and nothing below the first block', () => {
		expect(windowsBelow(10 * WINDOW, 1, 3)).toHaveLength(3)
		expect(windowsBelow(5, 6, 3)).toEqual([])
	})
})

test('windowsAfter gives only whole windows that end before the head', () => {
	expect(windowsAfter(100, 100 + 2 * WINDOW + 50, 8)).toEqual([
		[101, 100 + WINDOW],
		[101 + WINDOW, 100 + 2 * WINDOW],
	])
	expect(windowsAfter(100, 100 + WINDOW, 8)).toEqual([])
})

describe('parseTraded', () => {
	const word = (n: bigint) => n.toString(16).padStart(64, '0')
	const address = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, '0')}` as const
	const trader = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
	const log: Log = {
		address: '0x0000000000000000000000000000000000000001',
		topics: ['0xbb0b74e850d686d20d909509340e4d213c3bb33ba34ef449308b6e16211d0050', address(trader), address(trader)],
		data: `0x${word(1n)}${word(2_500_000n)}${word(7n * 10n ** 18n)}${word(25_000n)}`,
		blockNumber: '0xb1a2c3',
		logIndex: '0x5',
		transactionHash: '0xabc',
	}
	test('reads a trade', () => {
		expect(parseTraded(log, 1_798_000_000)).toEqual({ block: 0xb1a2c3, logIndex: 5, time: 1_798_000_000, buy: true, quote: 2_500_000n, tokens: 7n * 10n ** 18n, fee: 25_000n, trader, recipient: trader, tx: '0xabc' })
	})
	test('is not fooled by another event', () => {
		expect(parseTraded({ ...log, topics: log.topics.slice(0, 2) }, 1)).toBeUndefined()
		expect(parseTraded({ ...log, data: `0x${word(1n)}` }, 1)).toBeUndefined()
		expect(parseTraded({ ...log, topics: ['0x01', ...log.topics.slice(1)] }, 1)).toBeUndefined()
	})
})

describe('line', () => {
	test('holds the price between trades and ends on the last one', () => {
		const points = line([{ time: 50, price: 2 }, { time: 99, price: 3 }], 1, 0, 100)
		expect(points).toHaveLength(40)
		expect(points[0]).toBe(1)
		expect(points[20]).toBe(2)
		expect(points.at(-1)).toBe(3)
	})
	test('starts at the first trade when there was none before', () => {
		expect(line([{ time: 50, price: 2 }], undefined, 0, 100)).toEqual(Array(21).fill(2))
	})
})
