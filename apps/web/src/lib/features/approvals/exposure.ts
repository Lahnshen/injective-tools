// How much each approval exposes, and the page's total: what a spender could take now is the smaller of what the account
// holds and what it may take. Several spenders of one token can't take it more than once, so the total counts, per token,
// the largest exposure only.
import { isExpired } from './risk'
import type { Approval } from './types'

/** USD of a raw amount of a denom, when the price is known. */
export type Price = (denom: string, raw: bigint) => number | undefined

/** Base units that could be taken now: min(balance, allowance); none when expired, or for NFTs (no price). */
export function exposed(a: Approval, now = Date.now()): bigint {
	if (a.kind === 'operator' || isExpired(a.expiresAt, now)) return 0n
	const balance = BigInt(a.balance)
	const allowance = BigInt(a.allowance)
	return balance < allowance ? balance : allowance
}

const exposedUsd = (a: Approval, price: Price, now = Date.now()) => (a.denom ? price(a.denom, exposed(a, now)) : undefined)

/**
 * The total at risk in USD: per token, its largest exposure, summed. `unpriced` counts tokens with something exposed and
 * no price (left out of the total).
 */
export function totalAtRisk(approvals: Approval[], price: Price, now = Date.now()): { usd: number; unpriced: number } {
	const largest = new Map<string, bigint>()
	for (const a of approvals) {
		const amount = exposed(a, now)
		if (!a.denom || amount === 0n) continue
		if (amount > (largest.get(a.denom) ?? 0n)) largest.set(a.denom, amount)
	}
	let usd = 0
	let unpriced = 0
	for (const [denom, amount] of largest) {
		const value = price(denom, amount)
		if (value === undefined) unpriced++
		else usd += value
	}
	return { usd, unpriced }
}

/** Most at risk first (USD, then exposure in base units for unpriced ones), expired last. */
export function byRisk(approvals: Approval[], price: Price, now = Date.now()): Approval[] {
	const keyed = approvals.map((a) => ({ a, usd: exposedUsd(a, price, now) ?? -1, raw: exposed(a, now), expired: isExpired(a.expiresAt, now) }))
	keyed.sort((x, y) => Number(x.expired) - Number(y.expired) || y.usd - x.usd || (y.raw > x.raw ? 1 : y.raw < x.raw ? -1 : 0))
	return keyed.map((k) => k.a)
}

/** One key per approval row. */
export const approvalKey = (a: Approval) => `${a.kind}:${a.token}:${a.spender}:${a.tokenId ?? ''}`
