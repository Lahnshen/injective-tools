// /api/stats/live: the latest transactions and what the chain is busy with. The indexer's list of the last 100
// transactions is 1.1 MB, so it is read only while someone asks, at most every 2.5 s, and every viewer shares that read.
// Of each transaction only a few fields are kept (kinds.ts), newest first, at most 3,000 and none older than 5 minutes.
import { HTTPException } from 'hono/http-exception'
import { INDEXER } from '../../config'
import { getJson } from '../http'
import { liveTx, type IndexerTx } from './kinds'
import type { Live, LiveKind, LiveTx } from './types'

const LOAD_EVERY_MS = 2_500
const KEEP = 3_000
const KEEP_MS = 5 * 60_000
/** When a read fails, what is in memory is served while it is this young. */
const STALE_MS = 30_000
const SHOWN = 40

const LIVE_KINDS: readonly LiveKind[] = ['perps', 'spot', 'evm', 'contract', 'transfer', 'oracle', 'bridge', 'stake', 'other']
export const isLiveKind = (s: string): s is LiveKind => (LIVE_KINDS as readonly string[]).includes(s)

/** Newest first, by tx_number. */
let txs: LiveTx[] = []
let loadedAt = 0
let pending: Promise<void> | undefined
/** Answers made from the current `txs`, by kind ('' for all); emptied on every read. */
let answers = new Map<string, Live>()

/** Adds the newly listed transactions in front and drops what is too old or too many. */
export function merge(kept: LiveTx[], listed: LiveTx[], now: number): LiveTx[] {
	const newest = kept[0]?.n ?? -1
	const fresh = listed.filter((t) => t.n > newest).sort((a, b) => b.n - a.n)
	const all = fresh.length ? [...fresh, ...kept] : kept
	const cutoff = now - KEEP_MS
	let end = Math.min(all.length, KEEP)
	while (end > 0 && all[end - 1]!.time < cutoff) end--
	return end === all.length ? all : all.slice(0, end)
}

async function load() {
	const res = await getJson<{ data?: IndexerTx[] | null }>(`${INDEXER}/api/explorer/v1/txs?limit=100`, {}, 10_000)
	// Only the small LiveTx objects outlive this function: the parsed answer is let go.
	txs = merge(txs, (res.data ?? []).map(liveTx), Date.now())
	loadedAt = Date.now()
	answers = new Map()
}

/** Reads the list when the last read is older than LOAD_EVERY_MS (one read at a time); fails only without a recent copy. */
async function fresh() {
	if (Date.now() - loadedAt >= LOAD_EVERY_MS && !pending) {
		pending = load().finally(() => {
			pending = undefined
		})
	}
	if (!pending) return
	try {
		await pending
	} catch (err) {
		if (Date.now() - loadedAt > STALE_MS || !txs.length) throw err
	}
}

/** Transactions a second over the last 60 s of what is in memory, from the running numbers (gaps don't matter). */
function perSecond(list: LiveTx[]): number {
	const newest = list[0]
	if (!newest) return 0
	let oldest = newest
	for (const t of list) {
		if (t.time < newest.time - 60_000) break
		oldest = t
	}
	const seconds = (newest.time - oldest.time) / 1000
	return seconds > 0 ? Math.round(((newest.n - oldest.n) / seconds) * 10) / 10 : 0
}

export function answer(list: LiveTx[], kind?: LiveKind): Live {
	const counts = new Map<LiveKind, number>()
	for (const t of list) counts.set(t.kind, (counts.get(t.kind) ?? 0) + 1)
	const shown: LiveTx[] = []
	for (const t of list) {
		if (shown.length >= SHOWN) break
		if (!kind || t.kind === kind) shown.push(t)
	}
	const newest = list[0]
	const oldest = list.at(-1)
	return {
		txs: shown,
		perSecond: perSecond(list),
		mix: [...counts].map(([k, count]) => ({ kind: k, count })).sort((a, b) => b.count - a.count),
		seen: { txs: list.length, seconds: newest && oldest ? Math.round((newest.time - oldest.time) / 1000) : 0 },
		total: newest?.n ?? 0,
	}
}

export async function getLive(kind?: LiveKind): Promise<Live> {
	try {
		await fresh()
	} catch {
		throw new HTTPException(502, { message: 'The latest transactions could not be read. Try again in a few seconds.' })
	}
	const key = kind ?? ''
	let a = answers.get(key)
	if (!a) answers.set(key, (a = answer(txs, kind)))
	return a
}
