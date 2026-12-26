// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { bands, cw20Holders, CW20_BALANCES_START, dustLine, filterHolders, holdersCsv, median, NO_FILTERS, percentText, proportional, rank, shareOf, sum, tiers, topSum, Unreadable } from './holders'

const hex = (text: string) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase()
const key = (address: string) => '000762616C616E6365' + hex(address)
const value = (json: unknown) => btoa(JSON.stringify(json))
const A = 'inj1zdj9kqnknztl2xclm5ssv25yre09f8908d4923'
const B = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const LONG = 'inj1' + 'q'.repeat(58)

describe('cw20Holders', () => {
	test('the start key is the namespace', () => {
		expect(atob(CW20_BALANCES_START)).toBe('\x00\x07balance')
	})
	test('reads addresses and amounts, leaves out zeros', () => {
		const { holders, past } = cw20Holders([
			{ key: key(A), value: value('1000') },
			{ key: key(B), value: value('0') },
			{ key: key(LONG), value: value('5') },
		])
		expect(past).toBe(false)
		expect(holders).toEqual([
			{ address: A, amount: 1000n },
			{ address: LONG, amount: 5n },
		])
	})
	test('stops at the first key past the namespace', () => {
		const { holders, past } = cw20Holders([
			{ key: key(A), value: value('7') },
			{ key: '0008' + hex('balances') + hex(B), value: value('9') },
			{ key: key(B), value: value('9') },
		])
		expect(past).toBe(true)
		expect(holders).toEqual([{ address: A, amount: 7n }])
	})
	test('another layout is unreadable', () => {
		expect(() => cw20Holders([{ key: key(A), value: value({ amount: '1' }) }])).toThrow(Unreadable)
		expect(() => cw20Holders([{ key: '000762616C616E6365' + hex('alice'), value: value('1') }])).toThrow(Unreadable)
		expect(() => cw20Holders([{ key: key(A), value: '%%%' }])).toThrow(Unreadable)
	})
	test('keys may come in lower case', () => {
		expect(cw20Holders([{ key: key(A).toLowerCase(), value: value('3') }]).holders).toEqual([{ address: A, amount: 3n }])
	})
})

describe('sums and shares', () => {
	const list = rank([
		{ address: 'c', amount: 5n },
		{ address: 'a', amount: 50n },
		{ address: 'b', amount: 5n },
		{ address: 'd', amount: 40n },
	])
	test('rank sorts biggest first, ties by address', () => {
		expect(list.map((h) => [h.address, h.rank])).toEqual([
			['a', 1],
			['d', 2],
			['b', 3],
			['c', 4],
		])
	})
	test('sum and top', () => {
		expect(sum(list)).toBe(100n)
		expect(topSum(list, 2)).toBe(90n)
		expect(topSum(list, 10)).toBe(100n)
	})
	test('shares are exact for amounts past 2^53', () => {
		const huge = 10n ** 30n
		expect(shareOf(huge / 4n, huge)).toBe(0.25)
		expect(shareOf(1n, 3n)).toBeCloseTo(1 / 3, 12)
		expect(shareOf(5n, 0n)).toBe(0)
	})
	test('percentText is exact and cut off', () => {
		expect(percentText(1n, 3n)).toBe('33.333333')
		expect(percentText(1n, 4n)).toBe('25')
		expect(percentText(2n, 3n, 2)).toBe('66.66')
		expect(percentText(1n, 0n)).toBe('0')
	})
	test('median', () => {
		expect(median([])).toBe(0n)
		expect(median([{ amount: 9n }])).toBe(9n)
		expect(median(list)).toBe(22n) // (40 + 5) / 2, rounded down
		expect(median(list.slice(0, 3))).toBe(40n)
	})
	test('bands', () => {
		const many = rank(Array.from({ length: 250 }, (_, i) => ({ address: `x${i}`, amount: BigInt(i + 1) })))
		const parts = bands(many)
		expect(parts.map((p) => p.id)).toEqual(['top1', 'top10', 'top50', 'top200', 'rest'])
		expect(parts[0].amount).toBe(250n)
		expect(parts.reduce((a, p) => a + p.amount, 0n)).toBe(sum(many))
		expect(parts[4].amount).toBe(sum(many.slice(200)))
		expect(bands(list).map((p) => p.id)).toEqual(['top1', 'top10'])
	})
	test('tiers', () => {
		expect(tiers([{ amount: 10n }, { amount: 1n }, { amount: 999n }], 1000n, 2n)).toEqual({ percent: 2, tenth: 3, dust: 1 })
	})
	test('dustLine: a dollar in base units, or a millionth of the supply', () => {
		expect(dustLine(2, 6, 0n)).toBe(500_000n)
		expect(dustLine(0.001, 18, 0n)).toBe(1000n * 10n ** 18n)
		expect(dustLine(undefined, 6, 5_000_000n)).toBe(5n)
	})
})

describe('filters', () => {
	const kinds: Record<string, string> = { c: 'contract', m: 'module', z: 'burned' }
	const kindOf = (a: string) => kinds[a]
	const list = rank(['a', 'c', 'm', 'z'].map((address, i) => ({ address, amount: BigInt(10 - i) })))
	test('none keeps everyone', () => {
		expect(filterHolders(list, NO_FILTERS, kindOf)).toEqual(list)
	})
	test('each filter', () => {
		const pick = (f) => filterHolders(list, { ...NO_FILTERS, ...f }, kindOf).map((h) => h.address)
		expect(pick({ min: 9n })).toEqual(['a', 'c'])
		expect(pick({ contracts: true })).toEqual(['a', 'm', 'z'])
		expect(pick({ modules: true })).toEqual(['a', 'c'])
		expect(pick({ without: new Set(['a', 'z']) })).toEqual(['c', 'm'])
		expect(pick({ contracts: true, modules: true, min: 10n })).toEqual(['a'])
	})
	test('ranks stay the holder’s own', () => {
		expect(filterHolders(list, { ...NO_FILTERS, contracts: true }, kindOf).map((h) => h.rank)).toEqual([1, 3, 4])
	})
})

describe('files and sends', () => {
	test('CSV with exact amounts', () => {
		const csv = holdersCsv(
			[
				{ address: A, amount: 123456789012345678901234567n },
				{ address: B, amount: 1n },
			],
			18,
			123456789012345678901234568n,
		)
		expect(csv).toBe(`address,amount,share_percent\n${A},123456789.012345678901234567,99.999999\n${B},0.000000000000000001,0\n`)
	})
	test('proportional: rounded down, the rest stays', () => {
		expect(proportional(100n, [1n, 1n, 1n])).toEqual({ amounts: [33n, 33n, 33n], rest: 1n })
		expect(proportional(10n, [3n, 1n])).toEqual({ amounts: [7n, 2n], rest: 1n })
		expect(proportional(10n, [0n, 0n])).toEqual({ amounts: [0n, 0n], rest: 10n })
		const big = proportional(10n ** 27n, [10n ** 30n, 1n])
		expect(big.amounts[0] + big.amounts[1] + big.rest).toBe(10n ** 27n)
		expect(big.amounts[1]).toBe(0n)
	})
})
