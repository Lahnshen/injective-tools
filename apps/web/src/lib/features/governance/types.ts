// Governance (Cosmos SDK gov v1 on Injective). The list and the network figures come from the app's API
// (apps/api/src/lib/governance/types.ts has the same shapes); one proposal, its votes and deposits from the LCD (api.ts).
// Amounts are INJ base units (18 decimals) as decimal strings; times are ISO strings.

export type ProposalStatus = 'deposit' | 'voting' | 'passed' | 'rejected' | 'failed'

/** 'veto' is "No with veto". */
export type VoteOption = 'yes' | 'abstain' | 'no' | 'veto'

/** Voting power (INJ base units) per option. */
export type Tally = Record<VoteOption, string>

export type ProposalSummary = {
	id: number
	/** A legacy proposal's title comes from its content. */
	title: string
	status: ProposalStatus
	/** The type URL of each message ('/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade'); for MsgExecLegacyContent, the
	 *  content's own type ('/injective.exchange.v1beta1.SpotMarketLaunchProposal'). [] for a text proposal. */
	types: string[]
	proposer: string
	expedited: boolean
	submitTime: string
	depositEndTime: string
	/** Absent when the proposal never reached voting. */
	votingStartTime?: string
	votingEndTime?: string
	totalDeposit: string
	/** The final tally once voting ended; the live tally while voting (the API refreshes it every minute); zeros before. */
	tally: Tally
	/** Why a passed proposal's messages failed to run (status 'failed'). */
	failedReason?: string
}

export type ProposalsResponse = {
	/** Every proposal, newest first. */
	proposals: ProposalSummary[]
	/** When the API last read the chain (ms). */
	updatedAt: number
}

export type GovParams = {
	minDeposit: string
	expeditedMinDeposit: string
	/** The share of the minimum deposit a proposal must carry when it is submitted (0.1). */
	minInitialDepositRatio: number
	/** The smallest share of the minimum deposit one deposit may add (0.01). */
	minDepositRatio: number
	depositPeriodSeconds: number
	votingPeriodSeconds: number
	expeditedVotingPeriodSeconds: number
	/** Shares (0.334 = 33.4 %). Quorum: of bonded INJ. Thresholds: Yes of Yes + No + Veto; veto: Veto of all votes. */
	quorum: number
	threshold: number
	expeditedThreshold: number
	vetoThreshold: number
	/** Whether deposits are burned when the proposal is vetoed / misses quorum / ends its deposit period under the minimum. */
	burnVoteVeto: boolean
	burnVoteQuorum: boolean
	burnDepositPrevote: boolean
	/** Bonded INJ now: all voting power, for turnout. */
	bondedTokens: string
}

/** One proposal in full, for its page. */
export type Proposal = ProposalSummary & {
	/** Markdown as the proposer wrote it (a legacy proposal's content description; escaped line breaks restored). */
	summary: string
	/** v1 metadata: usually '' or '.', sometimes a link or JSON. */
	metadata: string
	/** The raw messages as the LCD gives them ('@type' plus fields), for the explorer's describers. */
	messages: Record<string, unknown>[]
}

/** A vote as the LCD has it (votes exist only while voting: the chain prunes them when voting ends). */
export type Vote = {
	voter: string
	/** One option with weight 1, or a split vote. */
	options: { option: VoteOption; weight: number }[]
}

export type Deposit = { depositor: string; amount: string }
