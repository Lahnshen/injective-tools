// The count of every transaction ever, counting up while you look. The API says the total every few seconds; between
// answers it goes on at the chain's pace, so it climbs steadily instead of jumping, and it never goes backwards: when it
// ran ahead, it waits for the chain to pass it.

export type Count = {
	/** The value at `at`. */
	from: number
	/** ms. */
	at: number
	/** How much it climbs a ms. */
	rate: number
	/** It stops climbing here (ms): when answers stop coming, it doesn't count on by itself for long. */
	until: number
}

/** Further behind than this many seconds of transactions, it jumps instead of catching up: a first answer, a tab back. */
const JUMP_SECONDS = 10

/** The count at `now`: a whole number. */
export function countAt(count: Count, now: number): number {
	return Math.floor(count.from + count.rate * (Math.max(count.at, Math.min(now, count.until)) - count.at))
}

/**
 * The count after an answer (`total` transactions, `perSecond` of them a second) at `now`, when the next one is due in
 * `every` ms: from where it is shown now (never lower) toward where the chain will be by the next answer.
 */
export function nextCount(previous: Count | undefined, total: number, perSecond: number, now: number, every: number): Count {
	const pace = Math.max(0, perSecond) / 1000
	let shown = previous ? countAt(previous, now) : total
	if (total - shown > pace * 1000 * JUMP_SECONDS) shown = total
	const target = total + pace * every
	return { from: shown, at: now, rate: Math.max(0, (target - shown) / every), until: now + 2 * every }
}
