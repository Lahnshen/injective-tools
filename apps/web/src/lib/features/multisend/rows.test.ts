// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import * as bech32 from '../../bridge/bech32'
import { cpuMs } from '../../cpu-ms'
import { MAX_ROWS, checkRows, isEmpty, newRow, placeRows, shownProblem } from './rows'

const bytes = (seed: number, length = 20) => Uint8Array.from({ length }, (_, i) => (seed * 37 + i * 11) & 255)
const hex = (b: Uint8Array) => '0x' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const inj = (seed: number) => bech32.bech32Encode('inj', bytes(seed))
const A = inj(1)
const B = inj(2)
const C = inj(3)
const DAO = bech32.bech32Encode('inj', bytes(4, 32))

const token = (denom: string, symbol: string, decimals: number) => ({ denom, symbol, name: symbol, decimals, kind: 'other', verified: true, sources: [] })
const INJ = token('inj', 'INJ', 18)
const USDT = token('peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', 'USDT', 6)
const CW20 = token(`cw20:${inj(40)}`, 'CWT', 6)
const WHOLE = token('factory/inj1creator/whole', 'WHOLE', 0)
const byDenom = new Map([INJ, USDT, CW20, WHOLE].map((t) => [t.denom, t]))
const tokenOf = (denom: string) => byDenom.get(denom) ?? token(denom, denom.slice(0, 12), 6)

const E18 = 10n ** 18n
const list = (extra = {}) => ({ mode: 'list', sameAmount: '', denom: 'inj', tokenOf, ...extra })
const same = (sameAmount: string, extra = {}) => list({ mode: 'same', sameAmount, ...extra })
/** Table rows from [address, amount, denom?] (ids 1, 2, 3…). */
const table = (...rows: [string, string, string?][]) =>
	rows.map(([address, amount, denom], i) => (denom ? { id: i + 1, address, amount, denom } : { id: i + 1, address, amount }))
const check = (rows, opts = list()) => checkRows(rows, opts)
/** The one row's problem, or its amount in base units. */
const one = (amount: string, denom?: string) => {
	const checked = check(table([A, amount, denom]))
	return checked.problems.get(1)?.amount ?? checked.recipients[0].amount
}

describe('checkRows', () => {
	test('rows become recipients, in order; line is the row number, empty rows counted', () => {
		const checked = check(table([A, '1.5'], ['', ''], ['  ', ' '], [B, '2', USDT.denom], [hex(bytes(9)), '0.5'], [` ${DAO} `, '3']))
		expect(checked.recipients).toEqual([
			{ line: 1, address: A, denom: 'inj', amount: 1_500_000_000_000_000_000n },
			{ line: 4, address: B, denom: USDT.denom, amount: 2_000_000n },
			{ line: 5, address: inj(9), denom: 'inj', amount: E18 / 2n },
			{ line: 6, address: DAO, denom: 'inj', amount: 3n * E18 },
		])
		expect(checked.problems.size).toBe(0)
		expect(checked.duplicates).toEqual([])
	})

	test('an inj1 address in capitals is the same address', () => {
		expect(check(table([A.toUpperCase(), '1'])).recipients[0].address).toBe(A)
	})

	test('a 0x address with a wrong checksum is refused; without one it is taken', () => {
		const good = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
		const problem = (address: string) => check(table([address, '1'])).problems.get(1)?.address
		expect(problem(good)).toBeUndefined()
		expect(problem(good.toLowerCase())).toBeUndefined()
		expect(problem(`0x${good.slice(2).toUpperCase()}`)).toBeUndefined()
		expect(problem(good.replace('C59', 'c59'))).toBe('Wrong 0x checksum')
		expect(problem(good.replace('371235a', '371235b'))).toBe('Wrong 0x checksum')
	})

	test('what is wrong with a row, by row id', () => {
		const typo = A.slice(0, -1) + (A.endsWith('q') ? 'p' : 'q') // bad checksum
		const checked = check(table(['hello', '1'], [A, ''], ['', '3'], ['cosmos1abc', 'x'], [typo, '-1'], [B, '1']))
		expect([...checked.problems]).toEqual([
			[1, { address: 'Not an Injective address' }],
			[2, { amount: 'Enter an amount' }],
			[3, { address: 'Enter an address' }],
			[4, { address: 'Not an Injective address', amount: 'Invalid amount' }],
			[5, { address: 'Not an Injective address', amount: 'Invalid amount' }],
		])
		expect(checked.recipients).toEqual([{ line: 6, address: B, denom: 'inj', amount: E18 }])
	})

	test('amounts as people write them', () => {
		expect(one('1')).toBe(E18)
		expect(one(' 1 000.5 ')).toBe(1000n * E18 + E18 / 2n)
		expect(one('1,000.5')).toBe(1000n * E18 + E18 / 2n)
		expect(one('1,000,000')).toBe(1_000_000n * E18)
		expect(one('1000,5')).toBe(1000n * E18 + E18 / 2n)
		expect(one('0,125', USDT.denom)).toBe(125_000n)
		expect(one('.5')).toBe(E18 / 2n)
		expect(one('0.000000000000000001')).toBe(1n)
		expect(one('1.50000000', USDT.denom)).toBe(1_500_000n) // trailing zeros aren't decimals
	})

	test('amounts that can\'t be paid', () => {
		expect(one('0')).toBe('Above 0')
		expect(one('0.000')).toBe('Above 0')
		expect(one('abc')).toBe('Invalid amount')
		expect(one('1e5')).toBe('Invalid amount')
		expect(one('1,000')).toBe('Use 1000 or 1.000')
		expect(one('0.0000001', USDT.denom)).toBe('USDT has 6 decimals')
		expect(one('0.0000000000000000001')).toBe('INJ has 18 decimals')
		expect(one('1.5', WHOLE.denom)).toBe('WHOLE has no decimals')
		expect(one('7', WHOLE.denom)).toBe(7n)
	})

	test('the same text is read in each row\'s own token', () => {
		const checked = check(table([A, '1.5'], [B, '1.5', USDT.denom], [C, '1.5', CW20.denom]))
		expect(checked.recipients.map((r) => [r.denom, r.amount])).toEqual([
			['inj', 1_500_000_000_000_000_000n],
			[USDT.denom, 1_500_000n],
			[CW20.denom, 1_500_000n],
		])
		// The main token is the default for rows without one.
		expect(check(table([A, '1.5']), list({ denom: USDT.denom })).recipients[0]).toMatchObject({ denom: USDT.denom, amount: 1_500_000n })
	})

	test('duplicates: one address twice in one token, as inj1 or 0x', () => {
		const checked = check(table([A, '1'], [B, '1'], [hex(bytes(1)), '2'], [B, '1', USDT.denom], [C, '1'], [C.toUpperCase(), '1']))
		expect(checked.duplicates).toEqual([A, C])
		// Rows to fix don't count.
		expect(check(table([A, '1'], [A, 'x'])).duplicates).toEqual([])
	})

	describe('same amount mode', () => {
		test('every row with an address gets the amount, in the main token; row amounts and tokens are ignored', () => {
			const checked = check(table([A, ''], ['', '5'], [B, 'x', USDT.denom], [hex(bytes(9)), '7']), same('2.5'))
			expect(checked.recipients).toEqual([
				{ line: 1, address: A, denom: 'inj', amount: 2_500_000_000_000_000_000n },
				{ line: 3, address: B, denom: 'inj', amount: 2_500_000_000_000_000_000n },
				{ line: 4, address: inj(9), denom: 'inj', amount: 2_500_000_000_000_000_000n },
			])
			expect(checked.problems.size).toBe(0)
		})

		test('the amount is read in the main token', () => {
			expect(check(table([A, '']), same('1.5', { denom: USDT.denom })).recipients[0].amount).toBe(1_500_000n)
		})

		test('while the amount is missing or wrong, recipients get 0 and rows show no problem (the page asks once)', () => {
			for (const amount of ['', 'x', '0', '0.0000001'])
				expect(check(table([A, '1'], [B, '1']), same(amount, { denom: USDT.denom }))).toEqual({
					recipients: [
						{ line: 1, address: A, denom: USDT.denom, amount: 0n },
						{ line: 2, address: B, denom: USDT.denom, amount: 0n },
					],
					problems: new Map(),
					duplicates: [],
				})
		})

		test('only addresses can be wrong', () => {
			const checked = check(table(['nope', ''], [A, ''], [A, '', USDT.denom]), same('1'))
			expect([...checked.problems]).toEqual([[1, { address: 'Not an Injective address' }]])
			expect(checked.duplicates).toEqual([A]) // the override is ignored: both rows pay INJ
		})
	})

	test('10,000 rows check in under 50 ms, and again after one edit', () => {
		const rows = Array.from({ length: MAX_ROWS }, (_, i) =>
			i % 3 === 0
				? { id: i + 1, address: hex(bytes(i)), amount: `${i + 1}` }
				: i % 3 === 1
					? { id: i + 1, address: inj(i), amount: `${i}.25`, denom: USDT.denom }
					: { id: i + 1, address: inj(i), amount: `${i},5` },
		)
		expect(check(rows).recipients).toHaveLength(MAX_ROWS) // and warms up
		const best = (next) =>
			Math.min(
				...Array.from({ length: 5 }, () => {
					const r = next()
					return cpuMs(() => check(r))
				}),
			)
		const cold = best(() => rows.map((r) => ({ ...r }))) // rows it hasn't seen
		const edited = rows.with(5_000, { ...rows[5_000], amount: '42' })
		const again = best(() => edited)
		expect(check(edited).recipients[5_000].amount).toBe(42n * E18)
		console.log(`check 10,000 rows: ${cold.toFixed(1)} ms cold, ${again.toFixed(1)} ms after one edit (best of 5)`)
		expect(cold).toBeLessThan(50)
		expect(again).toBeLessThan(50)
	})
})

describe('placeRows', () => {
	const rowsOf = (...texts: string[]) => texts.map((address) => newRow({ address, amount: address ? '1' : '' }))
	const addresses = (rows) => rows.map((r) => r.address)
	const incoming = [
		{ address: 'x', amount: '1' },
		{ address: 'y', amount: '2', denom: USDT.denom },
	]

	test('into an empty table: in place of its empty row', () => {
		const placed = placeRows(rowsOf(''), incoming)
		expect(placed.rows.map(({ id, ...r }) => r)).toEqual(incoming)
		expect(placed.dropped).toBe(0)
	})

	test('appended after the last row that isn\'t empty', () => {
		const rows = rowsOf('a', '', 'b', '', '')
		const placed = placeRows(rows, incoming)
		expect(addresses(placed.rows)).toEqual(['a', '', 'b', 'x', 'y'])
		expect(placed.rows.slice(0, 3)).toEqual(rows.slice(0, 3))
	})

	test('at a row: in place of it when it\'s empty, else after it', () => {
		expect(addresses(placeRows(rowsOf('a', '', 'b'), incoming, 1).rows)).toEqual(['a', 'x', 'y', 'b'])
		expect(addresses(placeRows(rowsOf('a', '', 'b'), incoming, 0).rows)).toEqual(['a', 'x', 'y', '', 'b'])
		expect(addresses(placeRows(rowsOf('a', 'b'), incoming, 1).rows)).toEqual(['a', 'b', 'x', 'y'])
		// A row that's gone (edited away meanwhile): appended instead.
		expect(addresses(placeRows(rowsOf('a', ''), incoming, 7).rows)).toEqual(['a', 'x', 'y'])
	})

	test('new rows get new ids', () => {
		const rows = rowsOf('a')
		const ids = placeRows(rows, incoming).rows.map((r) => r.id)
		expect(new Set(ids).size).toBe(3)
		expect(ids[0]).toBe(rows[0].id)
	})

	test(`at most ${MAX_ROWS.toLocaleString('en')} rows: the rest is dropped and counted`, () => {
		const full = Array.from({ length: MAX_ROWS - 1 }, () => newRow({ address: 'a', amount: '1' }))
		const placed = placeRows(full, [...incoming, ...incoming])
		expect(placed.rows).toHaveLength(MAX_ROWS)
		expect(placed.rows.at(-1).address).toBe('x')
		expect(placed.dropped).toBe(3)
		// Rows after the insert point count too.
		expect(placeRows(full, incoming, 0).rows[1].address).toBe('x')
		expect(placeRows(full, incoming, 0).dropped).toBe(1)
	})

	test('nothing to place in an empty table: one empty row stays', () => {
		const placed = placeRows([], [])
		expect(placed.rows).toHaveLength(1)
		expect(isEmpty(placed.rows[0])).toBe(true)
	})
})

describe('shownProblem', () => {
	const both = { address: 'Not an Injective address', amount: 'Invalid amount' }

	test('with no field focused, the whole problem', () => {
		expect(shownProblem(both)).toBe(both)
		expect(shownProblem(undefined, 'address')).toBeUndefined()
	})

	test('nothing yet about the field being typed in', () => {
		expect(shownProblem(both, 'address')).toEqual({ address: undefined, amount: 'Invalid amount' })
		expect(shownProblem(both, 'amount')).toEqual({ address: 'Not an Injective address', amount: undefined })
		expect(shownProblem({ address: 'Not an Injective address' }, 'address')).toBeUndefined()
	})

	test('no "Enter an …" while the row is being filled in', () => {
		expect(shownProblem({ amount: 'Enter an amount' }, 'address')).toBeUndefined()
		expect(shownProblem({ address: 'Enter an address' }, 'amount')).toBeUndefined()
		expect(shownProblem({ address: 'Enter an address', amount: 'Invalid amount' }, 'amount')).toBeUndefined()
		expect(shownProblem({ address: 'Enter an address', amount: 'Invalid amount' }, 'address')).toEqual({ address: undefined, amount: 'Invalid amount' })
		expect(shownProblem({ address: 'Enter an address' })).toEqual({ address: 'Enter an address' })
	})
})

describe('rows', () => {
	test('a row is empty when both fields are blank, whatever its token', () => {
		expect(isEmpty({ address: ' ', amount: '\t' })).toBe(true)
		expect(isEmpty({ address: '', amount: '', denom: USDT.denom })).toBe(true)
		expect(isEmpty({ address: '', amount: '0' })).toBe(false)
	})
})
