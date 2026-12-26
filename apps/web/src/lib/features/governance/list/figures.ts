// Figures for the governance list: the usual turnout, and an open proposal's votes as shares of the INJ that can vote.
import { VOTE_OPTIONS } from '../status'
import type { ProposalSummary, Tally, VoteOption } from '../types'

const total = (t: Tally) => VOTE_OPTIONS.reduce((sum, o) => sum + BigInt(t[o] || '0'), 0n)

/** a / b to 6 decimals, as a number only for display; 0 when b is 0. */
const ratio = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1_000_000n) / b) / 1_000_000 : 0)

/**
 * The median turnout of the last `n` proposals that went to a vote and ended: all votes as a share of `bonded` (the INJ
 * staked now; what was staked then isn't kept). Undefined with nothing to go by.
 */
export function usualTurnout(proposals: ProposalSummary[], bonded: bigint, n = 50): number | undefined {
	if (bonded <= 0n) return
	const ended = proposals
		.filter((p) => p.votingStartTime && (p.status === 'passed' || p.status === 'rejected' || p.status === 'failed'))
		.sort((a, b) => b.id - a.id)
		.slice(0, n)
		.map((p) => ratio(total(p.tally), bonded))
		.sort((a, b) => a - b)
	if (!ended.length) return
	const mid = Math.floor(ended.length / 2)
	return ended.length % 2 ? ended[mid] : (ended[mid - 1]! + ended[mid]!) / 2
}

/** Each option's votes as a share of the INJ that can vote (so together they're the turnout), in VOTE_OPTIONS order. */
export function sharesOfBonded(tally: Tally, bonded: bigint): { option: VoteOption; share: number }[] {
	return VOTE_OPTIONS.map((option) => ({ option, share: ratio(BigInt(tally[option] || '0'), bonded) }))
}
