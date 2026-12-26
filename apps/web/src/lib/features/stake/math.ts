// Staking figures for display (commission, APR) and the chain's limits on unbonding and redelegating. Floats are fine for
// the figures (estimates shown to the user); amounts that go on chain stay bigint (see messages.ts).
import { toHuman } from '$lib/format'
import { INJ_DECIMALS } from '$lib/injective/config'
import type { Delegation, StakeAccount, Validator } from './types'

/** Median commission of the active set (fraction); 0 when the list is empty. */
export function medianCommission(validators: Validator[]): number {
	const rates = validators.filter((v) => v.status === 'bonded' && !v.jailed).map((v) => v.commission)
	if (!rates.length) return 0
	rates.sort((a, b) => a - b)
	const mid = Math.floor(rates.length / 2)
	return rates.length % 2 ? rates[mid]! : (rates[mid - 1]! + rates[mid]!) / 2
}

/** A delegator's APR with a validator charging `commission`, from the network APR before commission. */
export const netApr = (apr: number, commission: number) => apr * (1 - commission)

/** A base-unit INJ amount as a float, for display math. */
export const injNumber = (raw: bigint) => Number(toHuman(raw, INJ_DECIMALS))

/** Whether a validator earns rewards for its delegators right now. */
export const isEarning = (v: Pick<Validator, 'status' | 'jailed'> | undefined) => !!v && v.status === 'bonded' && !v.jailed

/** Whether stake with a validator earns nothing now: it's jailed or out of the active set, or it keeps all the rewards. */
export const paysNothing = (v: Pick<Validator, 'status' | 'jailed' | 'commission'>) => !isEarning(v) || v.commission >= 1

/** The account's stake that earns nothing where it is, largest first. */
export const idleStake = (account: StakeAccount, find: (address: string) => Validator | undefined): Delegation[] =>
	account.delegations.filter((d) => {
		const v = find(d.validator)
		return d.amount > 0n && !!v && paysNothing(v)
	})

/** Where more stake goes by default: the account's largest validator that pays. Undefined: there's none, so choose one. */
export const mainValidator = (account: StakeAccount, find: (address: string) => Validator | undefined): string | undefined =>
	account.delegations.find((d) => {
		const v = find(d.validator)
		return d.amount > 0n && !!v && !paysNothing(v)
	})?.validator

/** The chain's default for the staking module's max_entries, used until the API says otherwise. */
export const MAX_ENTRIES = 7

/** Unbondings from `validator` still running: the chain refuses a new one once there are max_entries of them. */
export const unbondingsWith = (account: StakeAccount, validator: string) => account.unbondings.filter((u) => u.validator === validator).length

/**
 * When stake redelegated *to* `validator` finishes its unbonding period. Until then the chain refuses any redelegation
 * *from* it ("transitive redelegation"), whatever the amount. Undefined when nothing is pending.
 */
export const redelegationLockedUntil = (account: StakeAccount, validator: string): Date | undefined =>
	account.redelegations.filter((r) => r.to === validator).at(-1)?.completesAt

/** Redelegations from `from` to `to` still running: the chain refuses a new one once there are max_entries of them. */
export const redelegationsBetween = (account: StakeAccount, from: string, to: string) => account.redelegations.filter((r) => r.from === from && r.to === to).length

/** A commission rate as validators state it: "5%", "7.5%", "100%" (no trailing zeros). */
export const fmtCommission = (rate: number) => `${Number((rate * 100).toFixed(2))}%`
