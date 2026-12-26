import { Hono } from 'hono'
import { getAddress, isAddress } from 'viem'
import { evmAddressOf } from '../lib/address'
import { cached } from '../lib/cache'
import { parseRunupId, runupCandles, runupHolders, runupHoldings, runupLaunch, runupList, runupOwners, runupVenue, warmRunup } from '../lib/memes/runup'
import { parseSproutId, sproutCandles, sproutHolders, sproutHoldings, sproutLaunch, sproutList, sproutRecentTrades, sproutVenue } from '../lib/memes/sprout'
import { memeTokens } from '../lib/memes/tokens'
import { CANDLE_INTERVALS, type CandleInterval, type CurveVenue, type Hex, type ListPage, type ListPhase, type ListSort, type MemeHolding, type MemeLaunch } from '../lib/memes/types'
import { getPrices } from '../lib/tokens/prices'

// /api/memes — meme coins on sprout.fun and runup.fun (docs/research/memes.md).
//   GET /launches?source=all|sprout|runup&sort=newest|volume|mcap|graduating&phase=graduated&q=&limit=&cursor=
//                                   { items: MemeLaunch[], cursor: string | null }; 'all' merges both, sorted by `sort`;
//                                   phase=graduated: graduated coins only
//   GET /launch/:id                 MemeLaunch + { contract, trades (last 50), raised? }
//   GET /launch/:id/candles?interval=1m|5m|15m|1h|4h|1d&limit=   [{ time, open, high, low, close, volume }]
//   GET /launch/:id/holders         { holders: MemeHolder[] (at most 50, biggest first), missing? }
//   GET /owners/:token              every holder of a runup coin, base units: { supply, missing, owners: { address, amount }[] } | 404
//   GET /trades?limit=              MemeRecentTrade[]: the latest trades over every sprout.fun coin, newest first (≤ 50)
//   GET /venue/:token               CurveVenue | 404 (what $lib/features/memes/curves.ts trades on)
//   GET /tokens                     Token[] of every listed coin, priced where known (fakes and copies of other tokens left
//                                   out). The token registry (/api/tokens) has the same coins.
//   GET /holdings/:address          MemeHolding[] (inj1… or 0x…)
export const router = new Hono()

// Runup coins come from a chain scan: start it (or load the saved one) with the server.
warmRunup()

const SOURCES = ['all', 'sprout', 'runup'] as const
const SORTS: ListSort[] = ['newest', 'volume', 'mcap', 'graduating']
const MAX_LIMIT = 50

const bad = (message: string) => Object.assign(new Error(message), { status: 400 })

function intParam(value: string | undefined, fallback: number, min: number, max: number, name: string): number {
	if (value === undefined || value === '') return fallback
	if (!/^\d{1,7}$/.test(value)) throw bad(`${name} must be a whole number`)
	const n = Number(value)
	if (n < min || n > max) throw bad(`${name} must be between ${min} and ${max}`)
	return n
}

/** The key a page is sorted by, highest first. */
function sortKey(sort: ListSort, l: MemeLaunch): number {
	if (sort === 'newest') return l.createdAt ? Date.parse(l.createdAt) : 0
	if (sort === 'volume') return l.volume24hUsd ?? 0
	if (sort === 'mcap') return l.mcapUsd ?? 0
	return l.progressPct
}

/**
 * Both sources merged: each is read from its own offset (the cursor is "<sprout>.<runup>"), the two pages are merged by
 * the sort key, and the cursor advances each source by what this page took from it.
 */
async function mergedPage(sort: ListSort, q: string, limit: number, cursor: string | undefined, phase: ListPhase | undefined) {
	const m = /^(\d{1,7})\.(\d{1,7})$/.exec(cursor ?? '0.0')
	if (!m) throw bad('cursor must look like "12.30"')
	const [sOff, rOff] = [Number(m[1]), Number(m[2])]
	const [s, r] = await Promise.allSettled([sproutList(sort, q, sOff, limit, phase), runupList(sort, q, rOff, limit, phase)])
	if (s.status === 'rejected' && r.status === 'rejected') throw s.reason
	for (const x of [s, r]) if (x.status === 'rejected') console.warn('memes: a source failed, serving the other:', x.reason instanceof Error ? x.reason.message : x.reason)
	const sp: ListPage = s.status === 'fulfilled' ? s.value : { items: [] }
	const rp: ListPage = r.status === 'fulfilled' ? r.value : { items: [] }
	const items: MemeLaunch[] = []
	let i = 0
	let j = 0
	while (items.length < limit && (i < sp.items.length || j < rp.items.length)) {
		const a = sp.items[i]
		const b = rp.items[j]
		if (b === undefined || (a !== undefined && sortKey(sort, a) >= sortKey(sort, b))) items.push(sp.items[i++])
		else items.push(rp.items[j++])
	}
	// A source is done when it returned less than asked and this page took all of it; a failed source is retried next page.
	const sDone = s.status === 'fulfilled' && sp.items.length < limit && i >= sp.items.length
	const rDone = r.status === 'fulfilled' && rp.items.length < limit && j >= rp.items.length
	return { items, cursor: sDone && rDone ? null : `${sOff + i}.${rOff + j}` }
}

router.get('/launches', async (c) => {
	const source = c.req.query('source') ?? 'all'
	const sort = (c.req.query('sort') ?? 'newest') as ListSort
	const q = (c.req.query('q') ?? '').trim()
	if (!SOURCES.includes(source as (typeof SOURCES)[number])) return c.json({ error: 'source must be all, sprout or runup' }, 400)
	if (!SORTS.includes(sort)) return c.json({ error: 'sort must be newest, volume, mcap or graduating' }, 400)
	if (q.length > 64) return c.json({ error: 'q is at most 64 characters' }, 400)
	const phaseParam = c.req.query('phase') || undefined
	if (phaseParam !== undefined && phaseParam !== 'graduated') return c.json({ error: 'phase must be graduated' }, 400)
	const phase = phaseParam as ListPhase | undefined
	try {
		const limit = intParam(c.req.query('limit'), 24, 1, MAX_LIMIT, 'limit')
		const cursor = c.req.query('cursor') || undefined
		if (source === 'all') return c.json(await mergedPage(sort, q, limit, cursor, phase))
		const offset = intParam(cursor, 0, 0, 1_000_000, 'cursor')
		const page = await (source === 'sprout' ? sproutList : runupList)(sort, q, offset, limit, phase)
		const next = offset + page.items.length
		const more = page.items.length === limit && (page.total === undefined || next < page.total)
		return c.json({ items: page.items, cursor: more ? String(next) : null })
	} catch (err) {
		if ((err as { status?: number }).status === 400) return c.json({ error: (err as Error).message }, 400)
		throw err
	}
})

const validId = (id: string) => parseSproutId(id) !== undefined || parseRunupId(id) !== undefined

router.get('/launch/:id', async (c) => {
	const id = c.req.param('id')
	if (!validId(id)) return c.json({ error: 'id must be sprout:<core>:<onchainId> or runup:<index>' }, 400)
	const detail = await cached(`memes:launch:${id.toLowerCase()}`, 10_000, () => (id.startsWith('sprout:') ? sproutLaunch(id) : runupLaunch(id)))
	return detail ? c.json(detail) : c.json({ error: 'No such launch' }, 404)
})

router.get('/launch/:id/candles', async (c) => {
	const id = c.req.param('id')
	if (!validId(id)) return c.json({ error: 'id must be sprout:<core>:<onchainId> or runup:<index>' }, 400)
	const interval = (c.req.query('interval') ?? '1h') as CandleInterval
	if (!(interval in CANDLE_INTERVALS)) return c.json({ error: `interval must be one of ${Object.keys(CANDLE_INTERVALS).join(', ')}` }, 400)
	let limit: number
	try {
		limit = intParam(c.req.query('limit'), 300, 1, 500, 'limit')
	} catch (err) {
		return c.json({ error: (err as Error).message }, 400)
	}
	const candles = await (id.startsWith('sprout:') ? sproutCandles(id, interval, limit) : runupCandles(id, interval, limit))
	return candles ? c.json(candles) : c.json({ error: 'No such launch' }, 404)
})

router.get('/launch/:id/holders', async (c) => {
	const id = c.req.param('id')
	if (!validId(id)) return c.json({ error: 'id must be sprout:<core>:<onchainId> or runup:<index>' }, 400)
	const answer = await (id.startsWith('sprout:') ? sproutHolders(id).then((holders) => holders && { holders }) : runupHolders(id))
	return answer ? c.json(answer) : c.json({ error: 'No such launch' }, 404)
})

router.get('/trades', async (c) => {
	let limit: number
	try {
		limit = intParam(c.req.query('limit'), 20, 1, MAX_LIMIT, 'limit')
	} catch (err) {
		return c.json({ error: (err as Error).message }, 400)
	}
	return c.json(await sproutRecentTrades(limit))
})

router.get('/venue/:token', async (c) => {
	const raw = c.req.param('token')
	if (!isAddress(raw, { strict: false })) return c.json({ error: 'token must be a 0x address' }, 400)
	const token = getAddress(raw)
	const venue = await cached<CurveVenue | null>(`memes:venue:${token.toLowerCase()}`, 60_000, async () => (await sproutVenue(token)) ?? (await runupVenue(token)) ?? null)
	return venue ? c.json(venue) : c.json({ error: 'Not a sprout.fun or runup.fun coin' }, 404)
})

router.get('/owners/:token', async (c) => {
	const token = c.req.param('token')
	if (!isAddress(token, { strict: false })) return c.json({ error: 'token must be a 0x address' }, 400)
	const coin = await runupOwners(token)
	if (!coin) return c.json({ error: 'Not a runup.fun coin' }, 404)
	return c.json({ supply: String(coin.supply), missing: String(coin.missing), owners: coin.owners.map((o) => ({ address: o.address, amount: String(o.amount) })) })
})

router.get('/tokens', async (c) => {
	const tokens = await cached('memes:tokens', 60_000, async () => {
		const [list, prices] = await Promise.all([memeTokens(), getPrices().catch(() => ({}) as Record<string, number>)])
		return list.map((t) => (prices[t.denom] !== undefined ? { ...t, priceUsd: prices[t.denom] } : t))
	})
	return c.json(tokens)
})

router.get('/holdings/:address', async (c) => {
	const owner = evmAddressOf(c.req.param('address'))
	if (!owner) return c.json({ error: 'address must be an inj1… or 0x… account address' }, 400)
	const holdings = await cached(`memes:holdings:${owner.toLowerCase()}`, 30_000, async () => {
		const [s, r] = await Promise.all([sproutHoldings(owner as Hex), runupHoldings(owner as Hex)])
		return [...s, ...r].sort((a: MemeHolding, b: MemeHolding) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
	})
	return c.json(holdings)
})
