import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { getEconomy } from '../lib/stats/economy'
import { getLive, isLiveKind } from '../lib/stats/live'
import { getNetwork, startNetwork } from '../lib/stats/network'
import { getTrading } from '../lib/stats/trading'

// /api/stats: the numbers behind the explorer's home page (types in lib/stats/types.ts). Every answer is shared by all
// viewers: the live list is read at most every 2.5 s, the rest from caches and files that are filled in the background.
export const router = new Hono()

// The days and hours of /network are collected from the start, so the page has them when it first asks.
startNetwork()

router.get('/live', async (c) => {
	const kind = c.req.query('kind') || undefined
	if (kind !== undefined && !isLiveKind(kind)) throw new HTTPException(400, { message: `Unknown kind: ${kind.slice(0, 20)}` })
	return c.json(await getLive(kind), 200, { 'cache-control': 'no-store' })
})

router.get('/network', async (c) => c.json(await getNetwork(), 200, { 'cache-control': 'public, max-age=30' }))
router.get('/economy', async (c) => c.json(await getEconomy(), 200, { 'cache-control': 'public, max-age=300' }))
router.get('/trading', async (c) => c.json(await getTrading(), 200, { 'cache-control': 'public, max-age=60' }))
