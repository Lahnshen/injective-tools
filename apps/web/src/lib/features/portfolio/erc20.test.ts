// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { erc20OfDenom, erc20TransferTx } from './erc20'

const TOKEN = '0x4a55ac3DFb431Ba3AB405a7cce5F9D44d8b0C29e'
const TO = '0xff867e1f46c023dfc10267af765744ef7999f8f2'

describe('erc20TransferTx', () => {
	test('transfer(to, amount) on the token contract, amount exact', () => {
		// 123456789.123456789123456789 of an 18-decimal token: more digits than a float holds.
		const amount = 123456789123456789123456789n
		const tx = erc20TransferTx(`erc20:${TOKEN}`, TO, amount)
		expect(tx.to).toBe(TOKEN)
		expect(tx.data).toBe(`0xa9059cbb${TO.slice(2).padStart(64, '0')}${amount.toString(16).padStart(64, '0')}`)
	})
	test('refuses what is not an ERC-20 denom, and nothing to send', () => {
		expect(() => erc20TransferTx('inj', TO, 1n)).toThrow()
		expect(() => erc20TransferTx(`erc20:${TOKEN}`, TO, 0n)).toThrow()
		expect(erc20OfDenom('peggy0xdAC17F958D2ee523a2206206994597C13D831ec7')).toBeUndefined()
	})
})
