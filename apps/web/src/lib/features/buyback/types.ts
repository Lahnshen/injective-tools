// The /api/buyback response shapes (apps/api/src/routes/buyback.ts declares the same types; keep the two in step).
// Amounts are base units (strings); times are ISO strings.

export type Coin = { denom: string; amount: string }
/** A coin with its USD value, when a price is known. */
export type PricedCoin = Coin & { usd?: number }

/** upcoming: commits not open yet · open: commit window · closed: commits closed, auction running · settled: auction over, rewards claimable. */
export type Phase = 'upcoming' | 'open' | 'closed' | 'settled'

export type BuybackRound = {
	contractRoundId: number
	/** The chain burn-auction round the contract bids in. */
	chainRoundId: number
	phase: Phase
	commitStart: string
	commitEnd: string
	auctionEnd: string
	/** INJ base units. */
	totalCommitted: string
	roundCap: string
	walletCap: string
	minCommit: string
	/** First-come seats for addresses not on the whitelist. */
	slots: { used: number; total: number }
	/** INJ the contract bid in the chain auction ('0' until it bids). */
	bidAmount: string
	/** The revenue basket (raw base units per denom). */
	basket: PricedCoin[]
	/** Sum of the priced basket entries; null when no price is available. */
	basketUsd: number | null
	injPriceUsd: number | null
	/** INJ burned by every burn auction so far (base units) and its USD value at the time. */
	totalBurnedAllTime: { amount: string; usd: number | null } | null
}

export type JoinBlock = 'not_started' | 'round_closed' | 'already_joined' | 'blacklisted' | 'not_whitelisted' | 'round_full'

export type AccountRound = {
	contractRoundId: number
	chainRound: number
	/** INJ committed, base units ('0' when the commit was refunded). */
	deposited: string
	/** The contract sent the commit back (the address was excluded from the round): nothing was burned or earned. */
	refunded: boolean
	/** Rewards waiting to be claimed (the contract confirmed it, and the round's auction is over). */
	claimable: boolean
	/** What the claim paid out, with its USD value at the auction. */
	claimed: PricedCoin[]
	/** The reward share: what was claimed, or for claimable rounds the share the contract will pay. */
	earned: PricedCoin[]
}

export type Campaign = {
	id: string
	title: string
	/** The end of the stake window. */
	deadline: string
	active: boolean
	stakeWindowDays: number
	/** INJ (human units) to keep staked over the whole window: wallets older than the window, and newer ones. */
	requiredStakeOld: string
	requiredStakeNew: string
}

export type StakeCheck = {
	/** 'existing' (seen on chain before the window) needs requiredStakeOld, 'new' requiredStakeNew, 'too_new' can't qualify. */
	walletClass: 'existing' | 'new' | 'too_new'
	firstSeen: string | null
	/** INJ (human units) checked. */
	required: string
	from: string
	to: string
	/**
	 * passed: staked ≥ required for the whole window; failed: not (or 'too_new'); unknown: the staking index doesn't
	 * cover the window completely yet.
	 */
	result: 'passed' | 'failed' | 'unknown'
	/** Lowest stake seen in the window (INJ, human units). */
	minimumStaked?: string
	/** First time the stake was below the requirement. */
	firstViolation?: string
}

export type BuybackAccount = {
	address: string
	contractRoundId: number
	chainRoundId: number
	roundPhase: Phase
	/** The indexer's status for the chain round: 'whitelisted' | 'not_listed' | 'blacklisted' | 'unknown' (indexer down). */
	status: string
	/** On the contract's whitelist for the current round. */
	whitelisted: boolean
	joined: boolean
	/** INJ committed this round, base units. */
	deposit: string
	canJoin: boolean
	reason?: { code: JoinBlock; message: string }
	/** min(walletCap, roundCap − totalCommitted), base units ('0' when it can't join). */
	maxCommit: string
	/** Rounds this address took part in, newest first (includes the current one). Empty when historyError is set. */
	history: AccountRound[]
	/** Why the past rounds couldn't be loaded; the current round's verdict doesn't depend on them. */
	historyError?: string
	nextRound: {
		campaign: Campaign | null
		stakeCheck: StakeCheck | null
		/** Why the stake check is missing, when it failed or took too long ("couldn't check", never "not met"). */
		stakeCheckError?: string
	}
}

export type HistoryRound = {
	chainRound: number
	contractRoundId: number | null
	/** End of the chain auction. */
	endTime: string
	/** USD value of the basket at the auction. */
	basketUsd: number | null
	/** INJ bid by the winner (burned), base units. */
	winningBid: string
	winningBidUsd: number | null
	winner: string
}
