// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { importRows } from './parse'
import { peopleIn, planBatches, reportCsv, roughGas, templateCsv, totals, TX_GAS } from './plan'
import { checkRows } from './rows'

const CW20 = 'cw20:inj1cw20contract'
const bank = (n: number, denom = 'inj') => Array.from({ length: n }, (_, i) => ({ line: i + 1, address: `inj1bank${i}`, denom, amount: 1n }))
const cw20 = (n: number) => Array.from({ length: n }, (_, i) => ({ line: i + 1, address: `inj1cw${i}`, denom: CW20, amount: 1n }))
const sizes = (batches) => batches.map((b) => `${b.kind}:${b.recipients.length}`)

const USDC = 'erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'

describe('planBatches', () => {
	test('nothing to send', () => {
		expect(planBatches([])).toEqual([])
	})

	test('as many in a transaction as the chain takes', () => {
		expect(sizes(planBatches(bank(1)))).toEqual(['bank:1'])
		expect(sizes(planBatches(bank(1_064)))).toEqual(['bank:1064'])
		expect(sizes(planBatches(bank(2_482)))).toEqual(['bank:2482'])
		expect(sizes(planBatches(bank(2_483)))).toEqual(['bank:2482', 'bank:1'])
	})

	test('tokens that take more gas each: fewer fit', () => {
		expect(sizes(planBatches(bank(1_895, 'peggy0xusdt')))).toEqual(['bank:1894', 'bank:1'])
		expect(sizes(planBatches(bank(1_064, USDC)))).toEqual(['bank:423', 'bank:423', 'bank:218'])
		expect(sizes(planBatches(cw20(655)))).toEqual(['cw20:654', 'cw20:1'])
		// Mixed, what each one takes counts.
		const mixed = planBatches([...bank(300, USDC), ...bank(1_000)])
		expect(sizes(mixed)).toEqual(['bank:1024', 'bank:276'])
		for (const batch of mixed) expect(roughGas(batch.recipients)).toBeLessThanOrEqual(TX_GAS)
	})

	test('recipients that take more gas than the least', () => {
		expect(sizes(planBatches(bank(2_482), { scale: 2 }))).toEqual(['bank:1241', 'bank:1241'])
	})

	test('a recipient that takes more than a whole transaction still gets one', () => {
		expect(sizes(planBatches(bank(2), { scale: 1e9 }))).toEqual(['bank:1', 'bank:1'])
	})

	test('an address listed more than once is one payment: its rows stay together and take gas once', () => {
		// 1,064 rows for 490 addresses, like a season's rewards.
		const rows = Array.from({ length: 1_064 }, (_, i) => ({ line: i + 1, address: `inj1bank${i % 490}`, denom: USDC, amount: 1n }))
		const batches = planBatches(rows)
		expect(batches.map((b) => peopleIn(b.recipients))).toEqual([423, 67])
		expect(roughGas(batches[0].recipients)).toBe(423 * 170_000)
		expect(batches[0].recipients.slice(0, 4).map((r) => r.line)).toEqual([1, 491, 981, 2])
		expect(batches.flatMap((b) => b.recipients)).toHaveLength(1_064)
		// Another token for the same address is another payment.
		expect(roughGas([...bank(1), ...bank(1), ...bank(1, 'peggy0xusdt')])).toBe(29_000 + 38_000)
	})

	test('no longer a message than the wallet can take', () => {
		const address = (length: number) => 'inj1'.padEnd(length, 'q')
		const rows = (n: number, length = 42, denom = (_: number) => 'inj') => Array.from({ length: n }, (_, i) => ({ line: i + 1, address: address(length - 2) + String(i).padStart(2, '0'), denom: denom(i), amount: 1n }))
		// 106 characters, the denom and the digits of the amount each (110), and each token's total once (73).
		expect(sizes(planBatches(rows(30), { chars: 1_173 }))).toEqual(['bank:10', 'bank:10', 'bank:10'])
		// A contract's address is 20 characters longer.
		expect(sizes(planBatches(rows(30, 62), { chars: 1_173 }))).toEqual(['bank:8', 'bank:8', 'bank:8', 'bank:6'])
		// A token of its own for each: a total each.
		expect(sizes(planBatches(rows(30, 42, (i) => `t${String(i).padStart(2, '0')}`), { chars: 1_830 }))).toEqual(['bank:10', 'bank:10', 'bank:10'])
	})

	test('bank first, then CW20; each in the text order; indexes 0…n-1', () => {
		const mixed = [...cw20(3), ...bank(2), ...bank(2, 'peggy0xusdt'), ...cw20(4).slice(3)].map((r, i) => ({ ...r, line: i + 1 }))
		const batches = planBatches(mixed)
		expect(sizes(batches)).toEqual(['bank:4', 'cw20:4'])
		expect(batches.map((b) => b.index)).toEqual([0, 1])
		expect(batches.flatMap((b) => b.recipients.map((r) => r.line))).toEqual([4, 5, 6, 7, 1, 2, 3, 8])
	})
})

describe('totals', () => {
	test('per denom', () => {
		const t = totals([...bank(3), ...bank(2, 'peggy0xusdt'), { line: 9, address: 'x', denom: 'inj', amount: 10n }])
		expect([...t]).toEqual([
			['inj', 13n],
			['peggy0xusdt', 2n],
		])
	})
})

describe('reportCsv', () => {
	const tokens = {
		inj: { denom: 'inj', symbol: 'INJ', decimals: 18 },
		'peggy0xusdt': { denom: 'peggy0xusdt', symbol: 'USDT', decimals: 6 },
		[CW20]: { denom: CW20, symbol: 'Q,"T', decimals: 6 },
		'factory/inj1x/evil': { denom: 'factory/inj1x/evil', symbol: '=HYPERLINK("x")', decimals: 0 },
	}
	const tokenOf = (denom: string) => tokens[denom]

	test('one row per recipient with its batch\'s hash and status, escaped', () => {
		const batches = planBatches(
			[
				{ line: 1, address: 'inj1a', denom: 'inj', amount: 1_500_000_000_000_000_000n },
				{ line: 2, address: 'inj1b', denom: 'peggy0xusdt', amount: 2_000_001n },
				{ line: 3, address: 'inj1c', denom: CW20, amount: 5n },
				{ line: 4, address: 'inj1d', denom: 'factory/inj1x/evil', amount: 7n },
			],
			{ scale: 1e9 }, // one recipient in each
		)
		const states = [
			{ status: 'done', txHash: 'AB12' },
			{ status: 'failed', error: 'out of gas' },
			{ status: 'sending' },
		]
		expect(reportCsv(batches, states, tokenOf)).toBe(
			[
				'address,amount,token,denom,tx_hash,status',
				'inj1a,1.5,INJ,inj,AB12,done',
				'inj1b,2.000001,USDT,peggy0xusdt,,failed',
				`inj1d,7,"'=HYPERLINK(""x"")",factory/inj1x/evil,,sending`,
				`inj1c,0.000005,"Q,""T",${CW20},,pending`,
			].join('\n') + '\n',
		)
	})

	test('just the header when there is nothing', () => {
		expect(reportCsv([], [], tokenOf)).toBe('address,amount,token,denom,tx_hash,status\n')
	})
})

describe('templateCsv', () => {
	test('a header and commented examples that send nothing', () => {
		const csv = templateCsv()
		const lines = csv.trim().split('\n')
		expect(lines[0]).toBe('address,amount,token')
		expect(lines.length).toBeGreaterThanOrEqual(3)
		expect(lines.length).toBeLessThanOrEqual(4)
		expect(lines.slice(1).every((l) => l.startsWith('# '))).toBe(true)
		expect(csv).toContain('inj1')
		expect(csv).toContain('0x')

		const INJ = { denom: 'inj', symbol: 'INJ', decimals: 18 }
		const importOptions = { mode: 'list', denom: 'inj', resolveToken: () => INJ, tokenOf: () => INJ }
		const checkOptions = { mode: 'list', sameAmount: '', denom: 'inj', tokenOf: () => INJ }
		expect(importRows(csv, importOptions)).toEqual({ rows: [], skipped: [], header: 1, converted: [], rounded: false, unused: [] })
		// Even uncommented, the examples aren't addresses.
		const uncommented = importRows(csv.replace(/^# /gm, ''), importOptions).rows.map((r, i) => ({ id: i, ...r }))
		const checked = checkRows(uncommented, checkOptions)
		expect(checked.recipients).toEqual([])
		expect([...checked.problems.values()].map((p) => p.address)).toEqual(['Not an Injective address', 'Not an Injective address', 'Not an Injective address'])
	})
})
