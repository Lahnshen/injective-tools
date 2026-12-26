// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { layout } from './layout'

const funding = (group, to = '0.00275% an hour', from) => ({ what: 'Most funding per hour', to, why: 'Limits what longs and shorts pay each other.', group, ...(from ? { from } : {}) })

describe('how the settings a proposal changes are laid out', () => {
	test('markets of one kind leave it out of their names', () => {
		const same = layout([funding('AUDUSD/USDC PERP'), funding('EURUSD/USDC PERP')])
		expect(same).toEqual([{ names: ['AUDUSD', 'EURUSD'], kind: 'USDC perpetuals', rows: [funding('AUDUSD/USDC PERP')] }])
		const each = layout([funding('A/USDC PERP', '1%'), funding('B/USDC PERP', '2%'), funding('C/USDC PERP', '1%')])
		expect(each[0].kind).toBe('USDC perpetuals')
		expect(each[0].rows.map((r) => r.what)).toEqual(['A, C', 'B'])
		// Another quote or a spot market among them: every name in full.
		expect(layout([funding('A/USDC PERP'), funding('B/USDT PERP')])[0].names).toEqual(['A/USDC PERP', 'B/USDT PERP'])
		expect(layout([funding('A/USDC PERP'), funding('B/USDC')])[0].names).toEqual(['A/USDC PERP', 'B/USDC'])
		expect(layout([funding('A/USDC PERP')])).toEqual([{ names: ['A/USDC PERP'], rows: [funding('A/USDC PERP')] }])
	})

	test('the same change to many markets is said once, with the markets', () => {
		expect(layout([funding('AUDUSD'), funding('EURUSD'), funding('GBPUSD')])).toEqual([
			{ names: ['AUDUSD', 'EURUSD', 'GBPUSD'], rows: [funding('AUDUSD')] },
		])
	})

	test('one setting with a value of its own on each market becomes a list of markets', () => {
		expect(layout([funding('BTC', '1%', '2%'), funding('ETH', '3%'), funding('SOL', '1%', '2%')])).toEqual([
			{
				setting: { what: 'Most funding per hour', why: 'Limits what longs and shorts pay each other.' },
				rows: [
					{ what: 'BTC, SOL', from: '2%', to: '1%' },
					{ what: 'ETH', to: '3%' },
				],
			},
		])
	})

	test('a different start is a different change', () => {
		expect(layout([funding('BTC', '1%', '2%'), funding('ETH', '1%', '4%')])[0].rows).toEqual([
			{ what: 'BTC', from: '2%', to: '1%' },
			{ what: 'ETH', from: '4%', to: '1%' },
		])
	})

	test('markets that change in several ways keep their own rows, and the same set of them is said once', () => {
		const fee = (group, to) => ({ what: 'Taker fee', to, group })
		const blocks = layout([funding('BTC'), fee('BTC', '0.05%'), funding('ETH'), fee('ETH', '0.05%'), funding('SOL'), fee('SOL', '0.1%')])
		expect(blocks).toEqual([
			{ names: ['BTC', 'ETH'], rows: [funding('BTC'), fee('BTC', '0.05%')] },
			{ names: ['SOL'], rows: [funding('SOL'), fee('SOL', '0.1%')] },
		])
	})

	test('changes without a market stay a plain list', () => {
		const rows = [
			{ what: 'Time to unstake', to: '21 days' },
			{ what: 'Number of validators', from: '60', to: '43' },
		]
		expect(layout(rows)).toEqual([{ rows }])
		expect(layout([])).toEqual([])
	})

	test('a list of accounts under one heading is not merged into it', () => {
		const rows = [
			{ what: 'inj1a…b', to: 'Can publish prices', group: 'InjectiveLabs' },
			{ what: 'inj1c…d', to: 'Can’t publish prices', group: 'InjectiveLabs' },
		]
		expect(layout(rows)).toEqual([{ names: ['InjectiveLabs'], rows }])
	})
})
