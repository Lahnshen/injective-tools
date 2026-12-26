// Histories of coins launched on sprout.fun and runup.fun: the closes of their launchpad's candles, in their quote token.
import { cached } from '../cache'
import { runupCandles, runupVenue } from '../memes/runup'
import { sproutCandles, sproutVenue } from '../memes/sprout'
import type { CandleInterval, CurveVenue, Hex } from '../memes/types'
import { clean, type Point, type Range } from './grid'

/** Candles per range: an interval the launchpads have and enough of them to cover it. */
const CANDLES: Record<Range, { interval: CandleInterval; seconds: number; limit: number }> = {
	'1d': { interval: '15m', seconds: 900, limit: 100 },
	'7d': { interval: '1h', seconds: 3600, limit: 170 },
	'30d': { interval: '4h', seconds: 14400, limit: 182 },
	'90d': { interval: '1d', seconds: 86400, limit: 92 },
	'1y': { interval: '1d', seconds: 86400, limit: 367 },
}

/** How long one coin's candles may take. */
const WAIT_MS = 5_000

/** The coin's launch (id and quote), from the same lookups the trade panel uses; a launch never changes. */
const venueOf = (launchpad: 'sprout' | 'runup', token: Hex) =>
	cached<CurveVenue | null>(`history:venue:${token.toLowerCase()}`, 3600_000, async () => (await (launchpad === 'sprout' ? sproutVenue(token) : runupVenue(token))) ?? null)

// One coin after another, whoever asks: these sources are slow and shared with the meme pages.
let queue: Promise<unknown> = Promise.resolve()

/** After a launchpad's source fails, its coins are left out for this long rather than each asked again. */
const DOWN_MS = 60_000
const downUntil = { sprout: 0, runup: 0 }

export class SourceDown extends Error {}

/**
 * The coin's closes over the range in its quote token, and that quote's denom; undefined when it isn't a launch of
 * `launchpad`. Throws when its source can't be read or takes too long.
 */
export function launchHistory(launchpad: 'sprout' | 'runup', token: Hex, range: Range): Promise<{ quote: string; points: Point[] } | undefined> {
	if (Date.now() < downUntil[launchpad]) return Promise.reject(new SourceDown(`${launchpad} is down`))
	const job = queue.then(() => withTimeout(load(launchpad, token, range), WAIT_MS))
	queue = job.catch(() => {
		downUntil[launchpad] = Date.now() + DOWN_MS
	})
	return job
}

async function load(launchpad: 'sprout' | 'runup', token: Hex, range: Range) {
	const venue = await venueOf(launchpad, token)
	if (!venue) return undefined
	const { interval, seconds, limit } = CANDLES[range]
	const candles = await (launchpad === 'sprout' ? sproutCandles : runupCandles)(venue.launchId, interval, limit)
	if (!candles) return undefined
	const now = Date.now()
	// Stamped with the candle's opening time: its close is the price at its end, or now for the one still open.
	const points = clean(candles.map((c): Point => [Math.min((c.time + seconds) * 1000, now), Number(c.close)]))
	return { quote: venue.quoteDenom, points }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`no answer within ${ms / 1000} s`)), ms)))
	return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}
