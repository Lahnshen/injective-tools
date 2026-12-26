// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { allocation } from './allocation'
import { changeOf, piecesOf, ratios, topDenoms, worthOverTime } from './history'

const row = (denom, usd, countedIn) => ({ token: { denom }, raw: 1n, amount: 1, usd, countedIn })
const section = (key, holdings, title = key) => ({ key, title, holdings })

describe('piecesOf', () => {
	const pieces = piecesOf(
		[row('inj', 100), row('usdt', 50), row('hinj', 30, 'Liquid staking'), row('scam', undefined)],
		[
			section('liquid-staking', [{ id: 'hinj', label: 'hINJ', denom: 'hinj', amount: '1', usd: 30, inWallet: true }]),
			section('lending', [
				{ id: 'deposit-usdt', label: 'USDT', denom: 'usdt', amount: '1', usd: 200 },
				{ id: 'debt-inj', label: 'INJ', denom: 'inj', amount: '1', usd: -40 },
			]),
			section('trading', [{ id: 'sub:market', label: 'INJ/USDT', denom: 'usdt', amount: '1', usd: 25 }]),
			section('orders', [{ id: 'orders-market', label: 'INJ/USDC', usd: 10 }], 'Limit orders'),
			section('accounts', [{ id: 'free-inj', label: 'INJ', denom: 'inj', amount: '1', usd: 5 }]),
			section('nfts', [{ id: 'nft', label: 'Kid #1' }]),
		],
	)
	test('a balance a section counts is counted there, once; no value, no piece', () => {
		expect(pieces.filter((p) => p.denom === 'hinj')).toEqual([{ usd: 30, place: 'liquid-staking', denom: 'hinj' }])
		expect(pieces.some((p) => p.denom === 'scam')).toBe(false)
	})
	test('debts are negative', () => {
		expect(pieces.find((p) => p.place === 'lending' && p.usd < 0)).toEqual({ usd: -40, place: 'lending', denom: 'inj' })
	})
	test('perps and orders are dollars, money in a trading account is a token', () => {
		const of = (place) => pieces.filter((p) => p.place === place)
		expect(of('trading')).toEqual([{ usd: 25, place: 'trading', denom: 'usdt', dollars: true }])
		expect(of('orders')).toEqual([{ usd: 10, place: 'orders', dollars: true, label: 'Limit orders' }])
		expect(of('accounts')).toEqual([{ usd: 5, place: 'accounts', denom: 'inj' }])
	})
	test('the denoms worth most, debts by their size, dollars left out', () => {
		expect(topDenoms(pieces)).toEqual(['usdt', 'inj', 'hinj'])
		expect(topDenoms(pieces, 1)).toEqual(['usdt'])
	})
})

describe('ratios', () => {
	test('nulls before a token existed count as its first price; a gap keeps the price before it', () => {
		expect(ratios([null, null, 2, null, 4])).toEqual([0.5, 0.5, 0.5, 0.5, 1])
	})
	test('no price at all: none', () => {
		expect(ratios([null, null])).toBeUndefined()
		expect(ratios([])).toBeUndefined()
	})
})

describe('worthOverTime', () => {
	const history = { times: [1, 2, 3], prices: { inj: [10, 15, 20], usdt: [1, 1, 1], late: [null, 2, 4] } }
	test('a token follows its price, to its value now at the end', () => {
		const { values } = worthOverTime([{ usd: 200, place: 'wallet', denom: 'inj' }], history)
		expect(values).toEqual([100, 150, 200])
	})
	test('dollars stay as they are, even in a token with a history', () => {
		const { values } = worthOverTime([{ usd: 50, place: 'trading', denom: 'inj', dollars: true }], history)
		expect(values).toEqual([50, 50, 50])
	})
	test('a debt is negative and follows its token too', () => {
		const { values } = worthOverTime(
			[
				{ usd: 200, place: 'lending', denom: 'inj' },
				{ usd: -100, place: 'lending', denom: 'inj' },
			],
			history,
		)
		expect(values).toEqual([50, 75, 100])
	})
	test('nulls before a token existed: its first known price', () => {
		expect(worthOverTime([{ usd: 40, place: 'wallet', denom: 'late' }], history).values).toEqual([20, 20, 40])
	})
	test('a token missing from the history counts as constant, and is said', () => {
		const result = worthOverTime(
			[
				{ usd: 200, place: 'wallet', denom: 'inj' },
				{ usd: 30, place: 'wallet', denom: 'missing' },
				{ usd: -10, place: 'trading', dollars: true },
			],
			history,
		)
		expect(result.values).toEqual([120, 170, 220])
		expect(result.uncovered).toBe(30)
		expect(result.gross).toBe(240)
	})
	test('no times, no values', () => {
		expect(worthOverTime([{ usd: 5, place: 'wallet', denom: 'inj' }], { times: [], prices: {} }).values).toEqual([])
	})
})

describe('changeOf', () => {
	test('first to last, in dollars and as a fraction', () => {
		expect(changeOf([100, 150, 125])).toEqual({ usd: 25, pct: 0.25 })
	})
	test('first to a hovered point', () => {
		expect(changeOf([100, 150, 125], 1)).toEqual({ usd: 50, pct: 0.5 })
	})
	test('from a negative worth, a rise is a rise', () => {
		expect(changeOf([-100, -50])).toEqual({ usd: 50, pct: 0.5 })
	})
	test('from zero: dollars only; one point: none', () => {
		expect(changeOf([0, 10])).toEqual({ usd: 10, pct: undefined })
		expect(changeOf([10])).toBeUndefined()
	})
})

describe('allocation', () => {
	const pieces = [
		{ usd: 100, place: 'wallet', denom: 'inj' },
		{ usd: 300, place: 'staking', denom: 'inj' },
		{ usd: 50, place: 'wallet', denom: 'usdt' },
		{ usd: 200, place: 'lending', denom: 'usdt' },
		{ usd: -120, place: 'lending', denom: 'usdt' },
		{ usd: 20, place: 'trading', dollars: true, label: 'Open orders' },
		{ usd: 1, place: 'trading', dollars: true },
		{ usd: 5, place: 'wallet', denom: 'a' },
		{ usd: 4, place: 'wallet', denom: 'b' },
	]
	const label = (denom) => denom.toUpperCase()
	test('by token: debts apart, money in no token by what it is, else Other', () => {
		expect(allocation(pieces, 'tokens', label)).toEqual({
			parts: [
				{ id: 'inj', label: 'INJ', value: 400 },
				{ id: 'usdt', label: 'USDT', value: 250 },
				{ id: 'label:Open orders', label: 'Open orders', value: 20 },
				{ id: 'a', label: 'A', value: 5 },
				{ id: 'b', label: 'B', value: 4 },
				{ id: 'other', label: 'Other', value: 1 },
			],
			debts: 120,
		})
	})
	test('past max parts, the rest joins Other', () => {
		const { parts } = allocation(pieces, 'tokens', label, 2)
		expect(parts.map((p) => [p.id, p.value])).toEqual([
			['inj', 400],
			['usdt', 250],
			['other', 30],
		])
	})
	test('by place: supplied counts in full, the loan is named apart', () => {
		const { parts, debts } = allocation(pieces, 'places', label)
		expect(parts.map((p) => [p.label, p.value])).toEqual([
			['Staking', 300],
			['Lending', 200],
			['Wallet', 159],
			['Perps', 21],
		])
		expect(debts).toBe(120)
	})
})
