// How a tally stands against the rules that decide a proposal (cosmos-sdk x/gov v1, keeper/tally.go):
//   quorum: all votes, Abstain included, as a share of bonded INJ, at least `quorum`;
//   veto:   No with veto as a share of all votes, more than `vetoThreshold`, fails it (the deposit may be burned);
//   pass:   Yes as a share of Yes + No + No with veto (Abstain left out), more than `threshold` (`expeditedThreshold`
//           for an expedited proposal).
// The comparisons are made in bigint (voting power is ~1e25 base units); the shares are numbers only for display.
import { VOTE_OPTIONS } from './status'
import type { GovParams, Tally, VoteOption } from './types'

export type Standing = {
	votes: Record<VoteOption, bigint>
	/** Each option's share of all votes (0–1). */
	share: Record<VoteOption, number>
	/** All votes as a share of bonded INJ; undefined without the params. */
	turnout?: number
	quorate: boolean
	/** Yes of Yes + No + No with veto. */
	yes: number
	yesAbove: boolean
	/** No with veto of all votes. */
	veto: number
	vetoed: boolean
	/** The Yes share it must pass. */
	threshold: number
}

/** a / b as a number with 6 decimals, 0 when b is 0. */
const ratio = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1_000_000n) / b) / 1_000_000 : 0)
/** A share from the params (0.334) in millionths, exactly enough for the chain's 18-decimal values in use. */
const ppm = (x: number) => BigInt(Math.round(x * 1_000_000))

export function standing(tally: Tally, expedited: boolean, params: GovParams | undefined): Standing {
	const votes = Object.fromEntries(VOTE_OPTIONS.map((o) => [o, BigInt(tally[o] || '0')])) as Record<VoteOption, bigint>
	const total = votes.yes + votes.no + votes.veto + votes.abstain
	const counted = total - votes.abstain
	const share = Object.fromEntries(VOTE_OPTIONS.map((o) => [o, ratio(votes[o], total)])) as Record<VoteOption, number>
	const threshold = params ? (expedited ? params.expeditedThreshold : params.threshold) : 0.5
	const vetoThreshold = params?.vetoThreshold ?? 0.334
	const bonded = params ? BigInt(params.bondedTokens || '0') : 0n
	return {
		votes,
		share,
		turnout: params ? ratio(total, bonded) : undefined,
		quorate: !!params && bonded > 0n && total * 1_000_000n >= ppm(params.quorum) * bonded,
		yes: ratio(votes.yes, counted),
		yesAbove: counted > 0n && votes.yes * 1_000_000n > ppm(threshold) * counted,
		veto: share.veto,
		vetoed: total > 0n && votes.veto * 1_000_000n > ppm(vetoThreshold) * total,
		threshold,
	}
}
