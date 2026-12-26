// Helpers the staking and governance describers share: reading a message's events (what a delegation claimed, when an
// unbonding completes), and the non-amount values these modules carry (rates, dates, durations).
import type { Coin, ExplorerEvent } from '../api'
import { address, fmtDec, parseCoins, shiftDec, time, value } from './parts'
import type { DescribeContext, Part } from './types'

/** An event's attributes as a record. */
export const attrs = (e: ExplorerEvent): Record<string, string> => Object.fromEntries((e.attributes ?? []).map((a) => [a.key, a.value]))

/**
 * The attributes of the message's events of one type whose attributes match `match`. An attribute an event lacks
 * counts as a match: older chain versions emitted fewer of them (no delegator on withdraw_rewards, for instance).
 * Matching matters inside an authz exec, whose events hold every nested message's.
 */
export function eventsOf(ctx: DescribeContext, type: string, match: Record<string, string | string[]> = {}): Record<string, string>[] {
	return ctx.events
		.filter((e) => e.type === type)
		.map(attrs)
		.filter((a) => Object.entries(match).every(([k, want]) => a[k] === undefined || (Array.isArray(want) ? want.includes(a[k]) : a[k] === want)))
}

/** Coins added up by denom; zero amounts left out ('0stake' is how a withdrawal of nothing reads). */
export function sumCoins(list: Coin[]): Coin[] {
	const totals = new Map<string, bigint>()
	for (const c of list) {
		if (!/^\d+$/.test(c.amount)) continue
		totals.set(c.denom, (totals.get(c.denom) ?? 0n) + BigInt(c.amount))
	}
	return [...totals].filter(([, n]) => n > 0n).map(([denom, n]) => ({ denom, amount: n.toString() }))
}

/** The coins of an amount attribute across events, added up. */
export const eventCoins = (events: Record<string, string>[], key = 'amount'): Coin[] => sumCoins(events.flatMap((a) => parseCoins(a[key])))

// The distribution module's account: rewards and commission are paid from it (sha256('distribution'), 20 bytes).
const DISTRIBUTION_MODULE = 'inj1jv65s3grqf6v6jl3dp4t6c9t9rk99cd8dkncm8'

/**
 * Where a rewards withdrawal was paid when it isn't the delegator: their withdraw address, from the distribution
 * module's transfer of exactly that amount.
 */
export function paidTo(ctx: DescribeContext, delegator: string, amounts: string[]): string | undefined {
	const recipient = eventsOf(ctx, 'transfer', { sender: DISTRIBUTION_MODULE }).find((a) => amounts.includes(a.amount))?.recipient
	return recipient && recipient !== delegator ? recipient : undefined
}

/** A date-time ('2027-01-09T03:27:18Z', or a Date). Undefined for the zero time. */
export function date(at: string | Date): Part | undefined {
	const d = typeof at === 'string' ? new Date(at) : at
	if (Number.isNaN(d.getTime()) || d.getUTCFullYear() <= 1) return
	return time(d.getTime())
}

/** A unix time in seconds ('1701302400') as a date. */
export const unixDate = (seconds: string): Part | undefined => date(new Date(Number(seconds) * 1000))

/** A duration in seconds ('1814400' or '1814400s') in the largest whole unit: '21 days', '6 hours', '90 seconds'. */
export function duration(seconds: string): string {
	const s = Number(seconds.replace(/s$/, ''))
	const units: [number, string][] = [
		[86_400, 'day'],
		[3600, 'hour'],
		[60, 'minute'],
	]
	for (const [size, name] of units) {
		if (s >= size && s % size === 0) return `${s / size} ${name}${s / size === 1 ? '' : 's'}`
	}
	return `${s} second${s === 1 ? '' : 's'}`
}

/** A decimal ratio ('0.050000000000000000') as a percentage ('5%'), exact. Undefined for a missing one (''). */
export const pct = (ratio: string): Part | undefined => (ratio ? value(`${fmtDec(shiftDec(ratio, 2), 6)}%`, { title: ratio }) : undefined)

/** An address part, or undefined for a missing one (''), so a row of it is left out. */
export const addr = (a: string): Part | undefined => (a ? address(a) : undefined)

/** A plain object's fields as pretty JSON, with wasm byte code (hundreds of KB of base64) reduced to its size. */
export const json = (v: unknown): string => JSON.stringify(v, (k, x) => (k === 'wasm_byte_code' && typeof x === 'string' ? `<${base64Size(x)}>` : x), 2)

/** The size of base64 data in readable units ('512 KB'). */
export function base64Size(b64: string): string {
	const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)
	return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`
}
