// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { restakePlan } from './restake'

const INJ = 10n ** 18n
const reserve = INJ / 100n // 0.01 INJ
const d = (validator: string, rewards: bigint, amount = 100n * INJ) => ({ validator, amount, rewards })
const all = () => true

describe('restake', () => {
	test('each validator gets back its own rewards, as last read', () => {
		const plan = restakePlan([d('a', 3n * INJ), d('b', 5n * INJ), d('c', 0n)], all, INJ, reserve)
		expect(plan).toEqual([
			{ validator: 'b', amount: 5n * INJ },
			{ validator: 'a', amount: 3n * INJ },
		])
	})
	test('validators that earn nothing keep their rewards in the wallet', () => {
		const plan = restakePlan([d('a', 3n * INJ), d('jailed', 5n * INJ)], (v) => v !== 'jailed', INJ, reserve)
		expect(plan).toEqual([{ validator: 'a', amount: 3n * INJ }])
	})
	test('a wallet under the reserve keeps the difference, taken from the largest first', () => {
		const plan = restakePlan([d('a', reserve), d('b', 2n * reserve)], all, reserve / 4n, reserve)
		// 0.0075 INJ held back from b.
		expect(plan).toEqual([
			{ validator: 'b', amount: 2n * reserve - (reserve * 3n) / 4n },
			{ validator: 'a', amount: reserve },
		])
	})
	test('rewards smaller than what the wallet needs all stay there', () => {
		expect(restakePlan([d('a', 100n), d('b', 50n)], all, 0n, reserve)).toEqual([])
	})
	test('delegates never more than the rewards read', () => {
		const delegations = [d('a', 123456789n), d('b', 987654321n)]
		const plan = restakePlan(delegations, all, INJ, reserve)
		const total = plan.reduce((s, p) => s + p.amount, 0n)
		expect(total).toBe(123456789n + 987654321n)
	})
})
