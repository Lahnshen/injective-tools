// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { sharesOfBonded, usualTurnout } from './figures'

const INJ = 10n ** 18n
const tally = (yes: bigint, no = 0n) => ({ yes: String(yes * INJ), no: String(no * INJ), veto: '0', abstain: '0' })
const ended = (id: number, t, status = 'passed') => ({ id, status, votingStartTime: '2026-01-01T00:00:00Z', tally: t })

describe('usualTurnout', () => {
	test('the median of the last ones, against the INJ staked now', () => {
		const list = [ended(1, tally(10n)), ended(2, tally(30n)), ended(3, tally(20n), 'rejected'), { id: 4, status: 'voting', votingStartTime: 'x', tally: tally(90n) }]
		expect(usualTurnout(list, 100n * INJ)).toBe(0.2)
		// Only the last two: 0.3 and 0.2.
		expect(usualTurnout(list, 100n * INJ, 2)).toBe(0.25)
	})

	test('proposals that never reached a vote are left out; nothing to go by is undefined', () => {
		expect(usualTurnout([{ id: 1, status: 'rejected', tally: tally(0n) }], 100n * INJ)).toBeUndefined()
		expect(usualTurnout([ended(1, tally(10n))], 0n)).toBeUndefined()
	})
})

test('sharesOfBonded adds up to the turnout', () => {
	const shares = sharesOfBonded(tally(25n, 5n), 100n * INJ)
	expect(shares.map((s) => s.share)).toEqual([0.25, 0.05, 0, 0])
})
