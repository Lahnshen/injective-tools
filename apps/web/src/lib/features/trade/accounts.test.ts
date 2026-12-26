// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

// bun doesn't know runes: a pretend token list (USDT priced, GF without a price, SCAM unverified with a wild one).
const TOKENS = {
	inj: { denom: 'inj', symbol: 'INJ', decimals: 18, verified: true },
	usdt: { denom: 'usdt', symbol: 'USDT', decimals: 6, verified: true },
	gf: { denom: 'gf', symbol: 'GF', decimals: 18, verified: true },
	scam: { denom: 'scam', symbol: 'SCAM', decimals: 0, verified: false },
}
const PRICES = { inj: 5, usdt: 1, scam: 540 }
mock.module('$lib/tokens/tokens.svelte', () => ({
	loadTokens: async () => {},
	tokens: { loaded: true },
	tokenOf: (denom) => TOKENS[denom],
	usdValue: (denom, raw) => (PRICES[denom] === undefined ? undefined : (Number(raw) / 10 ** TOKENS[denom].decimals) * PRICES[denom]),
}))
mock.module('$lib/injective/config', () => ({ ENDPOINTS: { indexer: 'https://indexer' } }))
const { accountNumber, accountRows, freeFunds } = await import('./accounts')

const sub = (n) => `0x${'ab'.repeat(20)}${n.toString(16).padStart(24, '0')}`
const deposit = (n, denom, availableBalance) => ({ subaccountId: sub(n), denom, deposit: { totalBalance: availableBalance, availableBalance } })

test('accountNumber: the last 12 bytes', () => {
	expect(accountNumber(sub(0))).toBe(0n)
	expect(accountNumber(sub(1))).toBe(1n)
	expect(accountNumber(sub(300))).toBe(300n)
})

describe('freeFunds', () => {
	const free = freeFunds({
		portfolio: {
			subaccounts: [
				deposit(0, 'inj', '0.0000000038019'),
				deposit(0, 'usdt', '5000000'),
				deposit(1, 'inj', '774001000000000000'),
				deposit(1, 'usdt', '1135768.1'),
				deposit(1, 'gf', '0'),
				deposit(3, 'inj', '1000000000000000'),
			],
		},
	})
	test('whole base units only, rounded down: more than that the chain refuses', () => {
		expect(free.find((f) => f.denom === 'usdt').amount).toBe(1135768n)
	})
	test('the first account isn’t one of them: it trades from the wallet, and nothing can be taken out of it', () => {
		expect(free.map((f) => accountNumber(f.subaccountId))).toEqual([1n, 1n, 3n])
	})
	test('no trading accounts, nothing', () => {
		expect(freeFunds({ portfolio: {} })).toEqual([])
		expect(freeFunds({})).toEqual([])
	})
})

describe('accountRows', () => {
	const rows = accountRows([
		{ subaccountId: sub(1), denom: 'usdt', amount: 1135768n },
		{ subaccountId: sub(4), denom: 'inj', amount: 10n ** 15n },
		{ subaccountId: sub(1), denom: 'inj', amount: 774001n * 10n ** 12n },
		{ subaccountId: sub(1), denom: 'gf', amount: 10n ** 16n },
		{ subaccountId: sub(1), denom: 'scam', amount: 5000n },
	])
	test('one row per token, most valuable first; no price, no value; unverified tokens left out', () => {
		expect(rows.map((r) => [r.label, r.amount, r.usd === undefined ? undefined : Number(r.usd.toFixed(4))])).toEqual([
			['INJ', '775001000000000000', 3.875],
			['USDT', '1135768', 1.1358],
			['GF', '10000000000000000', undefined],
		])
	})
	test('each row keeps what every account holds, for the withdrawal, and says which accounts', () => {
		expect(rows[0].heldIn).toEqual([
			{ subaccountId: sub(4), amount: '1000000000000000' },
			{ subaccountId: sub(1), amount: '774001000000000000' },
		])
		expect(rows[0].sublabel).toBe('Trading account 1, 4')
	})
	test('dust has no row', () => {
		expect(accountRows([{ subaccountId: sub(2), denom: 'inj', amount: 10n ** 12n }])).toEqual([])
	})
})
