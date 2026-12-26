// How the latest transactions come in: an answer brings up to 40 at once, every few seconds. Shown all at once they'd
// be a blur, so they come one at a time, evenly over the time until the next answer, at most a few a second. When there
// are more than that, the ones let in are spread over the whole batch (the oldest, the newest and evenly between), so
// the list still moves through all of it.

/** The most that come in a second: more can't be read as they pass. */
const MAX_PER_SECOND = 3

/** `n` of the items, spread evenly from the first to the last (both kept); all of them when there are no more. */
export function spread<T>(items: T[], n: number): T[] {
	if (n >= items.length) return items.slice()
	if (n <= 0) return []
	if (n === 1) return [items[items.length - 1]]
	return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))])
}

/**
 * What comes in when: the answer's transactions (newest first, as the API lists them) that are newer than the newest on
 * screen (`after`, a running number), oldest first, at most MAX_PER_SECOND over `span` ms, one every span/count ms from
 * `now` on (the first at once).
 */
export function drip<T extends { n: number }>(answer: T[], after: number, span: number, now: number): { item: T; at: number }[] {
	const fresh = answer.filter((t) => t.n > after).sort((a, b) => a.n - b.n)
	const most = Math.max(1, Math.floor((span / 1000) * MAX_PER_SECOND))
	const picked = spread(fresh, most)
	const step = picked.length ? span / picked.length : 0
	return picked.map((item, i) => ({ item, at: now + i * step }))
}
