// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { called, humanizeKey } from './wasm-call'

test('a function’s name in words', () => {
	expect(humanizeKey('execute_orders_multiple')).toBe('Execute orders multiple')
	expect(humanizeKey('trailing_arithmetic_l_p')).toBe('Trailing arithmetic LP')
	expect(humanizeKey('executeBuyback')).toBe('Execute buyback')
	expect(humanizeKey('aggregate3Value')).toBe('Aggregate3 value')
	expect(humanizeKey('mintNFT')).toBe('Mint NFT')
	expect(humanizeKey('DEPOSIT')).toBe('Deposit')
})

test('and after the word “Call”, which it doesn’t repeat', () => {
	expect(called('executeBuyback')).toBe('execute buyback')
	expect(called('callDiamondWithEIP2612Signature')).toBe('diamond with EIP2612 signature')
	expect(called('NFTMint')).toBe('NFT mint')
	expect(called('call')).toBe('call')
	expect(called('caller')).toBe('caller')
})
