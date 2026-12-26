// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { standing } from './tally'

// Mainnet's rules and bonded INJ on Dec 24, 2026.
const params = {
	quorum: 0.334,
	threshold: 0.5,
	expeditedThreshold: 0.7,
	vetoThreshold: 0.334,
	bondedTokens: '55563943610674646586925378',
}
const E = 10n ** 18n
const tally = (yes: bigint, no: bigint, veto: bigint, abstain: bigint) => ({ yes: String(yes), no: String(no), veto: String(veto), abstain: String(abstain) })

describe('standing', () => {
	test('proposal #726 as the chain tallied it (Dec 24, 2026)', () => {
		const s = standing(
			{ yes: '13276092333623756363808532', abstain: '9407604783596287782849409', no: '81320852072503587036727', veto: '10100000000000000000' },
			false,
			params,
		)
		expect(s.turnout).toBeCloseTo(0.4097, 4)
		expect(s.quorate).toBe(true)
		expect(s.yes).toBeCloseTo(0.9939, 4) // Abstain left out
		expect(s.share.yes).toBeCloseTo(0.5832, 4) // of all votes
		expect(s.yesAbove).toBe(true)
		expect(s.vetoed).toBe(false)
	})

	test('quorum is reached at exactly the quorum', () => {
		const bonded = 1000n * E
		const p = { ...params, bondedTokens: String(bonded) }
		expect(standing(tally(0n, 0n, 0n, 334n * E), false, p).quorate).toBe(true) // Abstain counts for quorum
		expect(standing(tally(0n, 0n, 0n, 334n * E - 1n), false, p).quorate).toBe(false)
	})

	test('the threshold must be passed, not met', () => {
		expect(standing(tally(50n, 50n, 0n, 900n), false, params).yesAbove).toBe(false)
		expect(standing(tally(51n, 49n, 0n, 900n), false, params).yesAbove).toBe(true)
	})

	test('an expedited proposal needs more than 70%', () => {
		const t = tally(69n, 31n, 0n, 0n)
		expect(standing(t, false, params).yesAbove).toBe(true)
		expect(standing(t, true, params)).toMatchObject({ yesAbove: false, threshold: 0.7 })
	})

	test('veto counts against all votes, Abstain included', () => {
		// 334 veto of 1000 is not more than 33.4%; 335 is.
		expect(standing(tally(0n, 0n, 334n, 666n), false, params).vetoed).toBe(false)
		expect(standing(tally(0n, 0n, 335n, 665n), false, params).vetoed).toBe(true)
	})

	test('nobody voted', () => {
		expect(standing(tally(0n, 0n, 0n, 0n), false, params)).toMatchObject({ turnout: 0, quorate: false, yes: 0, yesAbove: false, vetoed: false })
	})

	test('only Abstain: nothing to pass', () => {
		expect(standing(tally(0n, 0n, 0n, 10n * E), false, params).yesAbove).toBe(false)
	})

	test('without the params there is no turnout', () => {
		expect(standing(tally(1n, 0n, 0n, 0n), false, undefined)).toMatchObject({ turnout: undefined, quorate: false })
	})
})
