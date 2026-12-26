import { Hono } from 'hono'
import { cached } from '../lib/cache'
import { lcd } from '../lib/http'
import { proposalsJson } from '../lib/governance/proposals'
import type { GovParams } from '../lib/governance/types'

// /api/governance: the gov parameters with the bonded total (for turnout), and the proposal list (slimmed and cached: the
// whole list is ~20 MB on the LCD because some proposals carry contract code). One proposal, its votes and deposits are
// read by the browser straight from the LCD.
export const router = new Hono()

const PARAMS_TTL = 10 * 60_000

type Coin = { denom: string; amount: string }
type LcdGovParams = {
	params: {
		min_deposit: Coin[]
		expedited_min_deposit: Coin[]
		min_initial_deposit_ratio: string
		min_deposit_ratio: string
		max_deposit_period: string
		voting_period: string
		expedited_voting_period: string
		quorum: string
		threshold: string
		expedited_threshold: string
		veto_threshold: string
		burn_vote_veto: boolean
		burn_vote_quorum: boolean
		burn_proposal_deposit_prevote: boolean
	}
}

const inj = (coins: Coin[]) => coins.find((c) => c.denom === 'inj')?.amount ?? '0'
/** '172800s' → 172800. */
const seconds = (d: string) => Number.parseFloat(d)

async function loadParams(): Promise<GovParams> {
	// Any params type answers with the whole set in `params`.
	const [{ params: p }, { pool }] = await Promise.all([
		lcd<LcdGovParams>('/cosmos/gov/v1/params/tallying'),
		lcd<{ pool: { bonded_tokens: string } }>('/cosmos/staking/v1beta1/pool'),
	])
	return {
		minDeposit: inj(p.min_deposit),
		expeditedMinDeposit: inj(p.expedited_min_deposit),
		minInitialDepositRatio: Number(p.min_initial_deposit_ratio),
		minDepositRatio: Number(p.min_deposit_ratio),
		depositPeriodSeconds: seconds(p.max_deposit_period),
		votingPeriodSeconds: seconds(p.voting_period),
		expeditedVotingPeriodSeconds: seconds(p.expedited_voting_period),
		quorum: Number(p.quorum),
		threshold: Number(p.threshold),
		expeditedThreshold: Number(p.expedited_threshold),
		vetoThreshold: Number(p.veto_threshold),
		burnVoteVeto: p.burn_vote_veto,
		burnVoteQuorum: p.burn_vote_quorum,
		burnDepositPrevote: p.burn_proposal_deposit_prevote,
		bondedTokens: pool.bonded_tokens,
	}
}

router.get('/params', async (c) => c.json(await cached('governance:params', PARAMS_TTL, loadParams)))

router.get('/proposals', async (c) => {
	const body = await proposalsJson()
	if (!body) return c.json({ error: 'Proposals are loading. Try again in a minute.' }, 503)
	return c.body(body, 200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=30' })
})
