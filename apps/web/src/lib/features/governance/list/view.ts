// How the list shows and filters proposals: the status filters, search, order, the lines of a row, result shares.
import { fmtDay, fmtLeft } from '$lib/dates'
import { kindOf } from '../kind'
import { plainKind } from '../plain/kind'
import { VOTE, VOTE_OPTIONS, isActive } from '../status'
import type { ProposalSummary, Tally, VoteOption } from '../types'

/** Failed: voted down, or passed but its messages failed to run (each row says which). */
export type Filter = 'all' | 'active' | 'passed' | 'failed'

export const FILTERS: { value: Filter; label: string }[] = [
	{ value: 'all', label: 'All' },
	{ value: 'active', label: 'Active' },
	{ value: 'passed', label: 'Passed' },
	{ value: 'failed', label: 'Failed' },
]

/** A filter from the address; links from before Failed held the rejected ones say `rejected`. */
export const filterOf = (value: string | null): Filter => (value === 'rejected' ? 'failed' : (FILTERS.find((f) => f.value === value)?.value ?? 'all'))

export function inFilter(p: ProposalSummary, filter: Filter): boolean {
	if (filter === 'all') return true
	if (filter === 'active') return isActive(p.status)
	if (filter === 'failed') return p.status === 'failed' || p.status === 'rejected'
	return p.status === filter
}

/** Title text (any case), or an id typed as '725' or '#725'. */
export function matches(p: ProposalSummary, query: string): boolean {
	const q = query.trim().toLowerCase()
	if (!q) return true
	const id = /^#?(\d+)$/.exec(q)?.[1]
	return (id !== undefined && p.id === Number(id)) || p.title.toLowerCase().includes(q)
}

/** How long an open proposal has left: "Ends in 2d 4h" (voting), "Deposit ends in 1d". */
export function timeLeft(p: ProposalSummary, now: number): string {
	if (p.status === 'voting' && p.votingEndTime) {
		const ms = Date.parse(p.votingEndTime) - now
		return ms > 0 ? `Ends in ${fmtLeft(ms)}` : 'Ending now'
	}
	const ms = Date.parse(p.depositEndTime) - now
	return ms > 0 ? `Deposit ends in ${fmtLeft(ms)}` : 'Deposit ending now'
}

/** The day an ended proposal ended: its voting end, or its deposit end when it never reached voting. */
export const endedOn = (p: ProposalSummary) => fmtDay(p.votingEndTime ?? p.depositEndTime)

/** What a proposal does, under its title: "Upgrades the chain’s software"; an open one's own headline once it's known. */
export const kindLine = (p: ProposalSummary, headline?: string) => headline ?? plainKind(p.types, (t) => kindOf([t])).short

/** Open proposals first, then the rest, each newest first. */
export const ordered = (list: ProposalSummary[]) =>
	[...list].sort((a, b) => Number(isActive(b.status)) - Number(isActive(a.status)) || b.id - a.id)

/** Each option's share of all votes (0–100), in VOTE_OPTIONS order; undefined when nobody voted. */
export function shares(tally: Tally): { option: VoteOption; pct: number }[] | undefined {
	const total = VOTE_OPTIONS.reduce((sum, o) => sum + BigInt(tally[o] || '0'), 0n)
	if (total === 0n) return
	// Basis points in bigint (voting power is ~1e25), then a float only for display.
	return VOTE_OPTIONS.map((option) => ({ option, pct: Number((BigInt(tally[option] || '0') * 10_000n) / total) / 100 }))
}

/** "Yes 82.10%, No 3.00%, …", for a result bar's label. */
export const sharesText = (list: { option: VoteOption; pct: number }[]) => list.map((s) => `${VOTE[s.option].label} ${s.pct.toFixed(2)}%`).join(', ')
