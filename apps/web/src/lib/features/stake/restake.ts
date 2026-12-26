// Restake: claim the rewards and delegate them back to the validators they came from, in one transaction. What's delegated
// is what was last read (whole base units, rounded down), so never more than the withdraws pay out a moment later.
import { GAS_RESERVE } from '$lib/injective/gas'
import type { Delegation } from './types'

export type RestakeStep = { validator: string; amount: bigint }

/**
 * What goes back to each validator. Only validators that `canRestake` (in the active set, not jailed: elsewhere it would
 * earn nothing; their rewards stay in the wallet). When the wallet holds less than `reserve` (for the next fees), the
 * difference is held back from the largest amounts first, so the wallet keeps it. Largest first, none of 0.
 */
export function restakePlan(delegations: Delegation[], canRestake: (validator: string) => boolean, balance: bigint, reserve = GAS_RESERVE): RestakeStep[] {
	const steps = delegations
		.filter((d) => d.rewards > 0n && canRestake(d.validator))
		.map((d) => ({ validator: d.validator, amount: d.rewards }))
		.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0))
	let short = balance < reserve ? reserve - balance : 0n
	for (const step of steps) {
		if (short === 0n) break
		const take = step.amount < short ? step.amount : short
		step.amount -= take
		short -= take
	}
	return steps.filter((s) => s.amount > 0n)
}
