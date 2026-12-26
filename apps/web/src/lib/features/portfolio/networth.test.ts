// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

// bun doesn't know runes: a pretend token list (USDT priced, SCAM unverified with a wild price).
const TOKENS = {
	inj: { denom: 'inj', symbol: 'INJ', decimals: 18, verified: true },
	usdt: { denom: 'usdt', symbol: 'USDT', decimals: 6, verified: true },
	hinj: { denom: 'hinj', symbol: 'hINJ', decimals: 18, verified: true },
	scam: { denom: 'scam', symbol: 'SCAM', decimals: 0, verified: false },
}
const PRICES = { inj: 5, usdt: 1, hinj: 5, scam: 540 }
mock.module('$lib/tokens/tokens.svelte', () => ({
	tokens: { prices: PRICES },
	tokenOf: (denom) => TOKENS[denom],
	usdValue: (denom, raw) => (Number(raw) / 10 ** TOKENS[denom].decimals) * PRICES[denom],
}))
const { notCounted, walletRows, walletUsd } = await import('./networth')

const E18 = 10n ** 18n
const liquid = {
	key: 'liquid-staking',
	title: 'Liquid staking',
	usd: 10 + 5,
	holdings: [
		// Read a moment later than the wallet's balance: still the same tokens.
		{ id: 'hinj', label: 'hINJ', denom: 'hinj', amount: (3n * E18).toString(), usd: 10, inWallet: true },
		// INJ unstaking isn't in the wallet: it must not claim the wallet's INJ.
		{ id: 'out', label: 'INJ unstaking', denom: 'inj', amount: E18.toString(), usd: 5 },
	],
}
const ready = (section) => ({ key: section.key, title: section.title, status: 'ready', section, error: '' })

describe('walletRows', () => {
	const rows = walletRows(
		[
			{ denom: 'inj', amount: (3n * E18).toString() },
			{ denom: 'usdt', amount: '1391304' },
			{ denom: 'hinj', amount: (2n * E18).toString() },
			{ denom: 'scam', amount: '5000' },
			{ denom: 'usdt', amount: '0' },
		],
		[liquid],
	)
	test('drops zero balances, sorts by value', () => {
		expect(rows.map((r) => r.token.symbol)).toEqual(['INJ', 'hINJ', 'USDT', 'SCAM'])
	})
	test('an unverified token has no price and no value', () => {
		const scam = rows.find((r) => r.token.symbol === 'SCAM')
		expect(scam.price).toBeUndefined()
		expect(scam.usd).toBeUndefined()
	})
	test('a balance a section lists is counted there, once', () => {
		expect(rows.find((r) => r.token.symbol === 'hINJ').countedIn).toBe('Liquid staking')
		expect(rows.find((r) => r.token.symbol === 'INJ').countedIn).toBeUndefined()
		// 3 INJ + 1.391304 USDT; hINJ is Liquid staking's, SCAM has no value.
		expect(walletUsd(rows)).toBeCloseTo(16.391304, 6)
	})
	test('6 decimals: base units, not floats of floats', () => {
		expect(rows.find((r) => r.token.symbol === 'USDT').amount).toBe(1.391304)
	})
})

describe('notCounted', () => {
	const slots = [
		{ key: 'staking', title: 'Staking', status: 'loading', section: null, error: '' },
		ready(liquid),
		{ key: 'trading', title: 'Trading', status: 'error', section: null, error: 'down' },
		{ key: 'nfts', title: 'NFTs', status: 'error', section: null, error: 'down' },
	]
	test('failed sections that would count are named; NFTs never count', () => {
		expect(notCounted(slots)).toEqual(['Trading'])
	})
})
