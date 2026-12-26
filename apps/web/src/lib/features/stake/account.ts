// The connected account's staking position, read straight from the LCD so it's fresh after every tx.
import { lcd } from '$lib/injective/rpc'
import { INJ_DENOM } from '$lib/injective/config'
import type { Delegation, RedelegationEntry, StakeAccount, UnbondingEntry, Validator, ValidatorStatus } from './types'

type Coin = { denom: string; amount: string }

type LcdValidator = {
	operator_address: string
	jailed: boolean
	status: string
	unbonding_time: string
	tokens: string
	description: { moniker: string; identity: string; website: string; details: string }
	commission: { commission_rates: { rate: string; max_rate: string } }
}

const STATUS: Record<string, ValidatorStatus> = {
	BOND_STATUS_BONDED: 'bonded',
	BOND_STATUS_UNBONDING: 'unbonding',
	BOND_STATUS_UNBONDED: 'unbonded',
}

/**
 * A validator as the LCD gives it. APR and voting-power share are left at 0: the page takes them from the API's
 * active set, and a validator missing from that set earns nothing and has no voting power anyway.
 */
function fromLcd(v: LcdValidator): Validator {
	return {
		operatorAddress: v.operator_address,
		moniker: v.description.moniker.trim() || v.operator_address,
		identity: v.description.identity,
		website: v.description.website,
		details: v.description.details,
		commission: Number(v.commission.commission_rates.rate),
		maxCommission: Number(v.commission.commission_rates.max_rate),
		votingPower: v.tokens,
		votingPowerShare: 0,
		status: STATUS[v.status] ?? 'unbonded',
		unbondsAt: v.status === 'BOND_STATUS_UNBONDING' ? new Date(v.unbonding_time) : undefined,
		jailed: v.jailed,
		apr: v.status === 'BOND_STATUS_BONDED' && !v.jailed ? undefined : 0,
	}
}

/** Rewards are decimal coins ("12.345…"); only whole base units can be withdrawn. */
const injFloor = (coins: Coin[] | undefined) => BigInt(coins?.find((c) => c.denom === INJ_DENOM)?.amount.split('.')[0] || '0')

const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n)

/** Loads delegations, rewards, unbondings, redelegations and the validators behind them for an inj1… address. Throws on failure. */
export async function loadStakeAccount(address: string): Promise<StakeAccount> {
	const [delegations, rewards, unbondings, redelegations, delegated, withdrawTo] = await Promise.all([
		lcd<{ delegation_responses: { delegation: { validator_address: string }; balance: Coin }[] }>(
			`/cosmos/staking/v1beta1/delegations/${address}?pagination.limit=200`,
		),
		lcd<{ rewards: { validator_address: string; reward: Coin[] }[] | null }>(`/cosmos/distribution/v1beta1/delegators/${address}/rewards`),
		lcd<{ unbonding_responses: { validator_address: string; entries: { creation_height: string; completion_time: string; balance: string }[] }[] }>(
			`/cosmos/staking/v1beta1/delegators/${address}/unbonding_delegations?pagination.limit=200`,
		),
		lcd<{
			redelegation_responses: { redelegation: { validator_src_address: string; validator_dst_address: string }; entries: { redelegation_entry: { completion_time: string } }[] }[]
		}>(`/cosmos/staking/v1beta1/delegators/${address}/redelegations?pagination.limit=200`),
		lcd<{ validators: LcdValidator[] }>(`/cosmos/staking/v1beta1/delegators/${address}/validators?pagination.limit=200`),
		lcd<{ withdraw_address: string }>(`/cosmos/distribution/v1beta1/delegators/${address}/withdraw_address`),
	])

	const rewardOf = new Map((rewards.rewards ?? []).map((r) => [r.validator_address, injFloor(r.reward)]))
	const list: Delegation[] = delegations.delegation_responses
		.map((d) => ({ validator: d.delegation.validator_address, amount: BigInt(d.balance.amount), rewards: rewardOf.get(d.delegation.validator_address) ?? 0n }))
		.filter((d) => d.amount > 0n || d.rewards > 0n)
		.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0))

	const entries: UnbondingEntry[] = unbondings.unbonding_responses
		.flatMap((u) =>
			u.entries.map((e) => ({ validator: u.validator_address, amount: BigInt(e.balance), completesAt: new Date(e.completion_time), creationHeight: e.creation_height })),
		)
		.filter((e) => e.amount > 0n)
		.sort((a, b) => a.completesAt.getTime() - b.completesAt.getTime())

	// The chain keeps completed entries until the next block touches them: only the ones still running matter.
	const now = Date.now()
	const moves: RedelegationEntry[] = redelegations.redelegation_responses
		.flatMap((r) =>
			r.entries.map((e) => ({ from: r.redelegation.validator_src_address, to: r.redelegation.validator_dst_address, completesAt: new Date(e.redelegation_entry.completion_time) })),
		)
		.filter((e) => e.completesAt.getTime() > now)
		.sort((a, b) => a.completesAt.getTime() - b.completesAt.getTime())

	const validators: Record<string, Validator> = {}
	for (const v of delegated.validators) validators[v.operator_address] = fromLcd(v)
	// A validator you only unbond from (stake fully withdrawn) isn't in the delegator's validator list.
	const missing = [...new Set(entries.map((e) => e.validator))].filter((v) => !validators[v])
	const extra = await Promise.all(missing.map((v) => lcd<{ validator: LcdValidator }>(`/cosmos/staking/v1beta1/validators/${v}`).catch(() => undefined)))
	for (const res of extra) if (res) validators[res.validator.operator_address] = fromLcd(res.validator)

	return {
		address,
		rewardAddress: withdrawTo.withdraw_address || address,
		delegations: list,
		unbondings: entries,
		redelegations: moves,
		totalStaked: sum(list.map((d) => d.amount)),
		totalRewards: sum(list.map((d) => d.rewards)),
		totalUnbonding: sum(entries.map((e) => e.amount)),
		validators,
	}
}
