// Native staking data. StakeOverview and Validator mirror apps/api/src/routes/stake.ts (keep them in step).

export type StakeOverview = {
	/** Yearly reward rate for a delegator before validator commission (fraction), corrected for the real block time. */
	apr: number
	/** The rate the chain's parameters state (nominal block time). Reference only. */
	nominalApr: number
	inflation: number
	/** Bonded INJ, base units. */
	bondedTokens: string
	bondedRatio: number
	communityTax: number
	unbondingDays: number
	/** Most unbonding (or redelegation) entries a delegator may have with one validator (or pair) at once. Older APIs omit it. */
	maxEntries?: number
	/** Total INJ supply, base units. */
	totalSupply: string
	/** Measured seconds per block (the API's last good measurement); null when none ever succeeded. */
	blockTime: number | null
	/** True when blockTime is null: apr is then the nominal figure, shown as an estimate ("≈"). */
	nominal: boolean
	nominalBlockTime: number
}

export type ValidatorStatus = 'bonded' | 'unbonding' | 'unbonded'

export type Validator = {
	operatorAddress: string
	/** What its blocks name it by, hex, upper case: only from our API. */
	consensus?: string
	moniker: string
	identity: string
	website: string
	details: string
	/** Commission rate (fraction). */
	commission: number
	maxCommission: number
	/** Bonded INJ, base units. */
	votingPower: string
	/** Share of all bonded INJ (fraction); 0 outside the active set. */
	votingPowerShare: number
	status: ValidatorStatus
	/** When a validator that left the active set ('unbonding') is done: stake moved away from it can move again then. */
	unbondsAt?: Date
	jailed: boolean
	/** Delegator APR with this validator (fraction); 0 when it earns nothing (jailed or not in the active set), undefined while it isn't known. */
	apr?: number
}

export type Delegation = {
	/** Validator operator address (injvaloper1…). */
	validator: string
	/** Staked INJ, base units. */
	amount: bigint
	/** Claimable INJ rewards from this validator, base units (rounded down to whole base units). */
	rewards: bigint
}

export type UnbondingEntry = {
	validator: string
	/** INJ still unbonding (after any slashing), base units. */
	amount: bigint
	completesAt: Date
	/** Distinguishes entries for the same validator. */
	creationHeight: string
}

/** Stake moved from one validator to another, still within the unbonding period. */
export type RedelegationEntry = {
	from: string
	to: string
	completesAt: Date
}

export type StakeAccount = {
	address: string
	/** Where claimed rewards are paid (the distribution module's withdraw address); the account itself by default. */
	rewardAddress: string
	/** Largest first. */
	delegations: Delegation[]
	/** Soonest first. */
	unbondings: UnbondingEntry[]
	/** Redelegations not yet complete, soonest first. */
	redelegations: RedelegationEntry[]
	totalStaked: bigint
	totalRewards: bigint
	totalUnbonding: bigint
	/** Every validator the account delegates to or unbonds from, any status, by operator address. */
	validators: Record<string, Validator>
}
