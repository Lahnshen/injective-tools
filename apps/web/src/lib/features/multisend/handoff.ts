// A list handed to Multisend from another page (Token holders, Balance checker): kept in memory and in sessionStorage
// (a reload keeps it) until the multisend page opens and takes it, once, into its draft. Taking it never starts a send;
// Undo puts back the draft that was there before.
import { MAX_ROWS, newRow } from './rows'
import type { Row } from './types'

export type HandOver = {
	/** inj1… or 0x…; `amount` in tokens (human units), as the table takes it. In 'same' mode the first amount is everyone's. */
	rows: { address: string; amount?: string }[]
	/** The token to send. */
	denom: string
	mode: 'list' | 'same'
	/** The page it comes from, for the line on Multisend: "214 addresses from Token holders". */
	from: string
}

/** What Multisend's draft holds (send.svelte.ts). */
export type DraftLike = { rows: Row[]; mode: 'list' | 'same'; denom: string; sameAmount: string }

/** A hand-over taken: how many rows came, from where, how many didn't fit, and how to put the old draft back. */
export type Taken = { count: number; from: string; dropped: number; undo: () => void }

const KEY = 'multisend-handoff'
let pending: HandOver | undefined

/** The browser's session storage; undefined where there is none, or it's refused (a private window). */
function storage(): Storage | undefined {
	try {
		return globalThis.sessionStorage
	} catch {
		return undefined
	}
}

/** Keeps `list` for Multisend to take. */
export function stash(list: HandOver) {
	pending = list
	try {
		storage()?.setItem(KEY, JSON.stringify(list))
	} catch {
		// Too big for the storage, or refused: memory still has it, only a reload would lose it.
	}
}

/** Keeps `list` and opens Multisend, which takes it. */
export async function handOver(list: HandOver) {
	stash(list)
	const { goto } = await import('$app/navigation')
	await goto('/multisend')
}

function read(): HandOver | undefined {
	if (pending) return pending
	try {
		const text = storage()?.getItem(KEY)
		const list = text ? (JSON.parse(text) as HandOver) : undefined
		return list && Array.isArray(list.rows) && typeof list.denom === 'string' ? list : undefined
	} catch {
		return undefined
	}
}

/** Puts a waiting hand-over into `draft` (at most MAX_ROWS rows) and forgets it; undefined when none waits. */
export function takeHandOver(draft: DraftLike): Taken | undefined {
	const list = read()
	pending = undefined
	try {
		storage()?.removeItem(KEY)
	} catch {
		// Nothing to forget.
	}
	if (!list?.rows.length) return
	const before = { rows: draft.rows, mode: draft.mode, denom: draft.denom, sameAmount: draft.sameAmount }
	const rows = list.rows.slice(0, MAX_ROWS)
	draft.rows = rows.map((r) => newRow({ address: r.address, amount: list.mode === 'list' ? (r.amount ?? '') : '' }))
	draft.mode = list.mode
	draft.denom = list.denom
	draft.sameAmount = list.mode === 'same' ? (rows.find((r) => r.amount)?.amount ?? '') : ''
	return { count: rows.length, from: list.from, dropped: list.rows.length - rows.length, undo: () => Object.assign(draft, before) }
}
