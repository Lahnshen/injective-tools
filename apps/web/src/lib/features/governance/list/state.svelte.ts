// The governance list's data: every proposal, from the app's API (cached there). Kept at module level so coming back to
// the page shows the last data at once while it reloads.
import { fetchProposal, fetchProposals } from '../api'
import type { ProposalSummary } from '../types'

export const govList = $state({
	/** Newest first; undefined until the first answer. */
	proposals: undefined as ProposalSummary[] | undefined,
	loading: false,
	/** The last failure (the API answers 503 with a message while it first reads the chain); '' after a success. */
	error: '',
})

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

// The API refreshes the list every minute; asking more often brings nothing new.
const LIST_TTL = 30_000
let listAt = 0

/** Loads the proposals (skipped while recent, unless forced). */
export async function loadProposals(force = false): Promise<void> {
	if (govList.loading || (!force && govList.proposals && Date.now() - listAt < LIST_TTL)) return
	govList.loading = true
	try {
		const { proposals } = await fetchProposals()
		govList.proposals = proposals
		govList.error = ''
		listAt = Date.now()
	} catch (err) {
		govList.error = message(err)
	} finally {
		govList.loading = false
	}
}

// --- Open proposals in plain words -----------------------------------------------------------------------------------

/** Each open proposal's headline by id, once worked out (kept for the page's life, so coming back shows them at once). */
export const openHeadlines = $state<Record<number, string>>({})
const asked = new Set<string>()

/**
 * Works out the headline of each open proposal not done yet for its status, one after the other, after the list is up.
 * A proposal that can't be read or put in words keeps its short kind line.
 */
export async function loadOpenHeadlines(open: ProposalSummary[]): Promise<void> {
	const todo = open.filter((p) => !asked.has(`${p.id}:${p.status}`))
	if (!todo.length) return
	for (const p of todo) asked.add(`${p.id}:${p.status}`)
	const [{ plainOf }, { realEnv }] = await Promise.all([import('../plain/plain'), import('../plain/env')])
	for (const p of todo) {
		try {
			const full = await fetchProposal(p.id)
			if (!full) continue
			const plain = await plainOf(full, realEnv)
			// A text proposal's headline only repeats its title: its kind says more.
			openHeadlines[p.id] = plain.topic === 'text' ? 'Asks the community’s opinion' : plain.headline
		} catch {
			// The kind line stays.
		}
	}
}
