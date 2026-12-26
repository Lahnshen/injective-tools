// /api/stats/network: transactions and blocks per day and per hour, counted exactly from the indexer's running numbers
// (series.ts). The marks at midnights (two years) and at hour starts (eight days) are collected in the background, three
// requests at a time, newest first, and saved as they come, so a restart goes on where it stopped and what is known is
// served meanwhile. Once filled, each new hour costs one request, and each new day one more.
import { INDEXER } from '../../config'
import { cached } from '../cache'
import { getJson } from '../http'
import { readData, writeData } from '../store'
import { DAY, HOUR, dayStart, dayTargets, daysFrom, hourTargets, hoursFrom, usualFrom, type Mark } from './series'
import type { Network } from './types'

const DAYS = 730
/** Eight days of hours: `usual` reads the last seven days at this time of day. */
const HOURS = 8 * 24
/** A moment is read only this long after it passed, once the indexer surely holds every transaction before it. */
const SETTLE_MS = 2 * 60_000
const PARALLEL = 3
const PAUSE_MS = 60_000
const TICK_MS = 60_000

const DAYS_FILE = 'stats-days.json'
const HOURS_FILE = 'stats-hours.json'
/** [ms, tx_number, height] per mark. */
type Saved = { version: 1; marks: [number, number, number][] }

const midnights = new Map<number, Mark>()
const hourMarks = new Map<number, Mark>()

type IndexerTxs = { data?: { tx_number: number; block_number: number; block_unix_timestamp: number }[] | null }

/** The running numbers at `ms`: the last transaction before it (looked for in the 10 minutes before, then 6 hours). */
async function markAt(ms: number): Promise<Mark> {
	for (const back of [10 * 60_000, 6 * HOUR]) {
		const res = await getJson<IndexerTxs>(`${INDEXER}/api/explorer/v1/txs?limit=1&start_time=${ms - back}&end_time=${ms}`, {}, 10_000)
		const tx = res.data?.[0]
		if (tx && tx.block_unix_timestamp <= ms) return { n: tx.tx_number, h: tx.block_number }
	}
	throw new Error(`no transaction before ${new Date(ms).toISOString()}`)
}

const toSaved = (marks: Map<number, Mark>): Saved => ({ version: 1, marks: [...marks].map(([ms, m]) => [ms, m.n, m.h]) })

async function restore(file: string, into: Map<number, Mark>) {
	const saved = await readData<Saved>(file)
	if (saved?.version !== 1 || !Array.isArray(saved.marks)) return
	for (const [ms, n, h] of saved.marks) if ([ms, n, h].every(Number.isFinite)) into.set(ms, { n, h })
}

const loaded = Promise.all([restore(DAYS_FILE, midnights), restore(HOURS_FILE, hourMarks)])

/** Drops the marks older than what is kept. */
function prune(now: number) {
	const oldestDay = dayStart(now) - DAYS * DAY
	for (const ms of midnights.keys()) if (ms < oldestDay) midnights.delete(ms)
	const oldestHour = now - (HOURS + 2) * HOUR
	for (const ms of hourMarks.keys()) if (ms < oldestHour) hourMarks.delete(ms)
}

/** Stores a mark wherever it belongs: at a midnight in the days, within the last eight days in the hours. */
function store(ms: number, mark: Mark, now: number) {
	if (ms === dayStart(ms) && ms >= dayStart(now) - DAYS * DAY) midnights.set(ms, mark)
	if (ms >= now - (HOURS + 1) * HOUR) hourMarks.set(ms, mark)
}

let crawling = false
let pausedUntil = 0

/** Reads the missing marks, newest first, PARALLEL at a time; pauses a minute after three failures in a row. */
async function crawl() {
	if (crawling || Date.now() < pausedUntil) return
	crawling = true
	try {
		await loaded
		const now = Date.now()
		prune(now)
		const due = (ms: number) => ms <= now - SETTLE_MS
		const todo = [...new Set([...hourTargets(now, HOURS).filter((ms) => due(ms) && !hourMarks.has(ms)), ...dayTargets(now, DAYS).filter((ms) => due(ms) && !midnights.has(ms))])].sort(
			(a, b) => b - a,
		)
		let failures = 0
		for (let i = 0; i < todo.length; i += PARALLEL) {
			const batch = todo.slice(i, i + PARALLEL)
			const results = await Promise.allSettled(batch.map(markAt))
			let changed = false
			results.forEach((r, j) => {
				if (r.status === 'fulfilled') {
					store(batch[j]!, r.value, now)
					changed = true
					failures = 0
				} else {
					failures++
					console.warn('stats: could not read a mark:', r.reason instanceof Error ? r.reason.message : r.reason)
				}
			})
			if (changed) await Promise.all([writeData(DAYS_FILE, toSaved(midnights)), writeData(HOURS_FILE, toSaved(hourMarks))])
			if (failures >= 3) {
				pausedUntil = Date.now() + PAUSE_MS
				return
			}
		}
	} finally {
		crawling = false
	}
}

let started = false
/** Starts the background collection (once), with the server. */
export function startNetwork() {
	if (started) return
	started = true
	void crawl()
	setInterval(() => void crawl(), TICK_MS).unref?.()
}

type ExplorerStats = { addresses: number; assets: number; txs_total: number; txs_30d: number }

async function build(): Promise<Network> {
	await loaded
	const now = Date.now()
	const midnight = dayStart(now)
	const [current, stats, start] = await Promise.all([
		markAt(now),
		getJson<ExplorerStats>(`${INDEXER}/api/explorer/v1/stats`, {}, 10_000),
		// Today's midnight before the crawl got to it (in the first minutes of a day or after a first start).
		midnights.get(midnight) ?? hourMarks.get(midnight) ?? markAt(midnight),
	])
	const usual = usualFrom(hourMarks, now)
	return {
		days: daysFrom(midnights, now, DAYS),
		hours: hoursFrom(hourMarks, now, 48),
		today: { txs: current.n - start.n, blocks: current.h - start.h, ...(usual !== undefined && { usual }) },
		// The stats endpoint's total lags (by ~15,000 transactions when checked): the running number now is exact.
		totals: { txs: Math.max(stats.txs_total, current.n), addresses: stats.addresses, assets: stats.assets, txs30d: stats.txs_30d },
		updatedAt: now,
	}
}

/** The answer, made at most once a minute. */
export const getNetwork = () => cached('stats:network', 60_000, build)
