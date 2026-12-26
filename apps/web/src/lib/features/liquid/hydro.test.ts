// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

// hydro.ts reads the chain through $lib/injective/rpc; these tests only use its pure math.
mock.module('$lib/injective/rpc', () => ({ lcd: () => undefined, wasmQuery: () => undefined }))
const { compoundAmount, injToYinj, lsdApr, yinjToInj } = await import('./hydro')

// A simulated 1 INJ yINJ stake from the test account (2026-12-24): the rewards it withdrew from each validator, what it
// restaked and the yINJ it minted.
const withdrawn = ['633493077823215296', '13618029412724', '1491927740', '4539394901234', '4630097979388', '4547848186616']
const state = {
	totalBonded: 139562520467793727009096n,
	totalSupply: 129571407943601621945455n,
	compound: 0n,
	currentBatchId: 135,
	currentBatchCreatedAt: 0,
	feeRate: 0.15,
}

describe('yINJ rate', () => {
	test('the compound is the withdrawn rewards less the fee, rounded like the contract', () => {
		const rewards = withdrawn.map((amount) => ({ reward: [{ denom: 'inj', amount: `${amount}.97` }] }))
		expect(compoundAmount(rewards, '0.150000000000000000')).toBe(538492352482779549n)
	})

	test('a stake mints exactly what the contract mints, once the compound is counted', () => {
		const compound = 538492352482779549n
		expect(injToYinj(10n ** 18n, { ...state, compound })).toBe(928407623829757017n)
		// Without it the page would promise more yINJ than the chain gives.
		expect(injToYinj(10n ** 18n, state)).toBeGreaterThan(928407623829757017n)
	})

	test('an unstake rounds the INJ owed down', () => {
		expect(yinjToInj(1n, state)).toBe(1n)
		expect(yinjToInj(10n ** 18n, state)).toBe((10n ** 18n * state.totalBonded) / state.totalSupply)
	})

	test('other denoms and missing rewards count as nothing', () => {
		expect(compoundAmount([{ reward: [{ denom: 'peggy0x', amount: '5' }] }, { reward: [] }], '0.15')).toBe(0n)
	})
})

describe('APR', () => {
	test('network APR after 5% commission and the 15% fee, as the chain paid out', () => {
		expect(lsdApr('yinj', 0.0771, 0.05, state)).toBeCloseTo(0.06226, 5)
	})
	test('hINJ shares its rewards with every hINJ minted', () => {
		const hinj = { ...state, totalBonded: 999n, totalSupply: 1000n }
		expect(lsdApr('hinj', 0.0771, 0.05, hinj)).toBeCloseTo(0.06226 * 0.999, 5)
	})
})
