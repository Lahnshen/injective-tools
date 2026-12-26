// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { idleStake, mainValidator, medianCommission, netApr, paysNothing, redelegationLockedUntil, redelegationsBetween, unbondingsWith } from './math'

const day = (n: number) => new Date(Date.UTC(2027, 0, n))
const account = {
	unbondings: [
		{ validator: 'a', amount: 1n, completesAt: day(2), creationHeight: '1' },
		{ validator: 'a', amount: 1n, completesAt: day(3), creationHeight: '2' },
		{ validator: 'b', amount: 1n, completesAt: day(4), creationHeight: '3' },
	],
	// Soonest first, as loadStakeAccount sorts them.
	redelegations: [
		{ from: 'a', to: 'b', completesAt: day(5) },
		{ from: 'c', to: 'b', completesAt: day(9) },
		{ from: 'a', to: 'b', completesAt: day(10) },
	],
}

describe('chain limits', () => {
	test('unbondings are counted per validator', () => {
		expect(unbondingsWith(account, 'a')).toBe(2)
		expect(unbondingsWith(account, 'z')).toBe(0)
	})
	test('stake redelegated to a validator can leave it only after the last such move completes', () => {
		expect(redelegationLockedUntil(account, 'b')).toEqual(day(10))
		expect(redelegationLockedUntil(account, 'a')).toBeUndefined()
	})
	test('redelegations are counted per pair', () => {
		expect(redelegationsBetween(account, 'a', 'b')).toBe(2)
		expect(redelegationsBetween(account, 'b', 'a')).toBe(0)
	})
})

describe('stake that earns nothing', () => {
	const v = (status = 'bonded', jailed = false, commission = 0.05) => ({ status, jailed, commission })
	const set = { gone: v('unbonded', true), leaving: v('unbonding'), greedy: v('bonded', false, 1), good: v(), small: v('bonded', false, 0.1) }
	const stakes = (...list: [string, bigint][]) => ({ delegations: list.map(([validator, amount]) => ({ validator, amount, rewards: 0n })) })
	const find = (address: string) => set[address]

	test('a validator pays nothing when it is out, jailed or keeps it all', () => {
		expect(Object.keys(set).filter((k) => paysNothing(set[k]))).toEqual(['gone', 'leaving', 'greedy'])
		expect(paysNothing(v('bonded', true))).toBe(true)
	})
	test('what lies with those, without rows that are only rewards or a validator nobody knows', () => {
		const account = stakes(['gone', 90n], ['good', 9n], ['greedy', 5n], ['unknown', 3n], ['leaving', 0n])
		expect(idleStake(account, find).map((d) => d.validator)).toEqual(['gone', 'greedy'])
	})
	test('more stake goes to the largest that pays, not simply to the largest', () => {
		expect(mainValidator(stakes(['gone', 90n], ['good', 9n], ['small', 5n]), find)).toBe('good')
		expect(mainValidator(stakes(['gone', 90n], ['good', 0n]), find)).toBeUndefined()
	})
})

describe('APR', () => {
	const v = (commission: number, status = 'bonded', jailed = false) => ({ commission, status, jailed })
	test('the median skips validators that earn nothing', () => {
		expect(medianCommission([v(0.05), v(0.1), v(0.07), v(1, 'unbonded'), v(0.9, 'bonded', true)])).toBe(0.07)
		expect(medianCommission([v(0.05), v(0.1)])).toBeCloseTo(0.075)
		expect(medianCommission([])).toBe(0)
	})
	test('commission comes off the network APR', () => {
		expect(netApr(0.0771, 0.05)).toBeCloseTo(0.073245)
		expect(netApr(0.0771, 1)).toBe(0)
	})
})
