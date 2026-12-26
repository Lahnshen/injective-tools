// A send in progress, written to localStorage at each step, so a reload, a crash or a closed tab halfway doesn't lose
// which transactions went out: the next visit shows the send where it stopped. One at a time per browser.
import type { Net } from '$lib/injective/config'
import type { Batch, BatchState, RowInput } from './types'

const KEY = 'multisend'

export type SavedDraft = { rows: RowInput[]; mode: 'list' | 'same'; denom: string; sameAmount: string }

export type Journal = {
	/** Tells one send from another. */
	id: string
	net: Net['id']
	/** The account that sends (inj1…). */
	from: string
	memo: string
	draft: SavedDraft
	batches: Batch[]
	states: BatchState[]
}

/** The saved send; undefined when there is none (or storage is blocked). */
export function readJournal(): Journal | undefined {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Journal | null
		if (!saved?.id || !Array.isArray(saved.batches) || saved.batches.length !== saved.states?.length) return
		// Amounts are bigints, which JSON doesn't have: they're saved as text.
		return { ...saved, batches: saved.batches.map((b) => ({ ...b, recipients: b.recipients.map((r) => ({ ...r, amount: BigInt(r.amount) })) })) }
	} catch {
		return
	}
}

/** Saves the send; false when the browser won't (storage blocked or full). */
export function writeJournal(journal: Journal): boolean {
	try {
		localStorage.setItem(KEY, JSON.stringify(journal, (_, value) => (typeof value === 'bigint' ? value.toString() : value)))
		return true
	} catch {
		return false
	}
}

export function clearJournal() {
	try {
		localStorage.removeItem(KEY)
	} catch {
		// Storage blocked: nothing was saved either.
	}
}
