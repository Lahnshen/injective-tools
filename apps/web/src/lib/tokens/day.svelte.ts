// The 24 h change of a token, the same on every page: its price now over what it cost a day ago, and the line of that day.
// The day's prices come from
// the app's API (GET /api/tokens/history), once per token for all pages, and count for five minutes.
import { SvelteMap } from 'svelte/reactivity'
import { apiGet } from '$lib/api'
import { poll } from '$lib/poll'
import { tokens } from './tokens.svelte'

const BATCH = 40
const BATCH_WAIT_MS = 120
const KEEP_MS = 5 * 60_000

/** A token's last 24 hours: a price every half hour (null: a gap), its first and last known one; null: it has no history. */
const days = new SvelteMap<string, { line: (number | null)[]; first: number; last: number } | null>()
const askedAt = new Map<string, number>()
let queue: string[] = []
let timer: ReturnType<typeof setTimeout> | undefined

/** Asks for a token's day, unless that was done in the last five minutes. Tokens asked for together go in one request. */
export function wantDay(denom: string) {
	const at = askedAt.get(denom)
	if (at !== undefined && Date.now() - at < KEEP_MS) return
	askedAt.set(denom, Date.now())
	queue.push(denom)
	timer ??= setTimeout(flush, BATCH_WAIT_MS)
}

function flush() {
	timer = undefined
	while (queue.length) {
		const batch = queue.slice(0, BATCH)
		queue = queue.slice(BATCH)
		apiGet<{ prices: Record<string, (number | null)[]> }>(`/tokens/history?denoms=${batch.map(encodeURIComponent).join(',')}&range=1d`).then(
			(h) => {
				for (const denom of batch) {
					const line = h.prices[denom] ?? []
					const known = line.filter((p): p is number => p !== null && p > 0)
					days.set(denom, known.length > 1 ? { line, first: known[0]!, last: known.at(-1)! } : null)
				}
			},
			// Asked for again the next time something shows the token; until then it's without one, rather than still loading.
			() =>
				batch.forEach((denom) => {
					askedAt.delete(denom)
					if (!days.has(denom)) days.set(denom, null)
				}),
		)
	}
}

/** Keeps the day of each of `denoms()` fresh while the component that calls this is on the page. */
export function keepDays(denoms: () => string[]) {
	$effect(() => {
		const list = denoms()
		return poll(async () => list.forEach(wantDay), KEEP_MS)
	})
}

/** The token's last 24 hours, to draw: undefined until its day is in (wantDay), null without a history. */
export const dayLine = (denom: string): (number | null)[] | null | undefined => {
	const day = days.get(denom)
	return day ? day.line : day
}

/** What the token cost at the end of its day: for one the app has no price of. */
export const dayPrice = (denom: string): number | undefined => days.get(denom)?.last

/** The token's 24 h change as a fraction (0.05 = +5%); undefined until its day is in (wantDay), or without a history. */
export function dayChange(denom: string): number | undefined {
	const day = days.get(denom)
	return day ? (tokens.prices[denom] ?? day.last) / day.first - 1 : undefined
}
