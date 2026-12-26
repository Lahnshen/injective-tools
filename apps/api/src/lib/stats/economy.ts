// /api/stats/economy: INJ's price, supply and stake, and Injective's TVL and stablecoins over the last year. Read every
// 30 minutes; the last good copy is kept on disk and served at once after a restart. INJ's figures are needed for an
// answer; the price history, TVL and stablecoins may each fail on their own and then keep their last good value (or are
// left out).
import { overview } from '../../routes/stake'
import { getJson } from '../http'
import { readData, writeData } from '../store'
import { getPrices } from '../tokens/prices'
import { swr } from '../tokens/util'
import { DAY, dayStart } from './series'
import type { Economy, Point } from './types'

const TTL = 30 * 60_000
const FILE = 'stats-economy.json'
const YEAR_DAYS = 365
const INJ_ID = 'coingecko:injective-protocol'
const LLAMA_TIMEOUT = 15_000

/** Whole INJ from base units (18 decimals). Display only. */
const wholeInj = (base: string) => Number(BigInt(base) / 10n ** 12n) / 1e6

/** DefiLlama's timestamps (s, near midnight) as UTC midnights (ms), oldest first, the last year only, one per day. */
export function daily(points: [seconds: number, value: number][], now: number): Point[] {
	const from = dayStart(now) - YEAR_DAYS * DAY
	const byDay = new Map<number, number>()
	for (const [s, v] of points) {
		const day = Math.round((s * 1000) / DAY) * DAY
		if (day >= from && Number.isFinite(v)) byDay.set(day, v)
	}
	return [...byDay].sort((a, b) => a[0] - b[0])
}

async function priceHistory(now: number): Promise<Point[]> {
	// From a midnight, so each daily point lands within seconds of one (from noon, rounding would pair some up).
	const start = (dayStart(now) - YEAR_DAYS * DAY) / 1000
	const res = await getJson<{ coins: Record<string, { prices: { timestamp: number; price: number }[] }> }>(
		`https://coins.llama.fi/chart/${INJ_ID}?start=${start}&span=${YEAR_DAYS}&period=1d`,
		{},
		LLAMA_TIMEOUT,
	)
	const prices = res.coins[INJ_ID]?.prices ?? []
	if (!prices.length) throw new Error('DefiLlama has no INJ prices')
	return daily(prices.map((p) => [p.timestamp, p.price]), now)
}

async function tvl(now: number): Promise<Economy['tvl']> {
	const rows = await getJson<{ date: number; tvl: number }[]>('https://api.llama.fi/v2/historicalChainTvl/Injective', {}, LLAMA_TIMEOUT)
	const history = daily(rows.map((r) => [Number(r.date), r.tvl]), now)
	const last = history.at(-1)
	if (!last) throw new Error('DefiLlama has no TVL for Injective')
	return { now: last[1], history }
}

async function stablecoins(now: number): Promise<Economy['stablecoins']> {
	const rows = await getJson<{ date: string | number; totalCirculatingUSD?: Record<string, number> }[]>('https://stablecoins.llama.fi/stablecoincharts/Injective', {}, LLAMA_TIMEOUT)
	// Every peg (peggedUSD, peggedEUR…) in USD, added up.
	const sum = (pegs: Record<string, number> = {}) => Object.values(pegs).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
	const history = daily(rows.map((r) => [Number(r.date), sum(r.totalCirculatingUSD)]), now)
	const last = history.at(-1)
	if (!last) throw new Error('DefiLlama has no stablecoins for Injective')
	return { now: last[1], history }
}

const warn = (what: string, err: unknown) => console.warn(`stats: ${what} failed:`, err instanceof Error ? err.message : err)

/** The last good answer: in memory once read, from disk after a restart. */
let last: Economy | undefined
const restored = readData<Economy>(FILE).then((saved) => {
	if (saved?.inj && Array.isArray(saved.inj.history)) last ??= saved
})

async function load(): Promise<Economy> {
	await restored
	const now = Date.now()
	const [prices, chain, history, tvlNow, stableNow] = await Promise.allSettled([
		getPrices(),
		overview(),
		priceHistory(now),
		tvl(now),
		stablecoins(now),
	])
	if (prices.status === 'rejected') throw prices.reason
	if (chain.status === 'rejected') throw chain.reason
	const price = prices.value.inj
	if (!price) throw new Error('No INJ price')
	const supply = wholeInj(chain.value.totalSupply)
	const staked = wholeInj(chain.value.bondedTokens)
	const ok = <T>(r: PromiseSettledResult<T>, what: string): T | undefined => {
		if (r.status === 'fulfilled') return r.value
		warn(what, r.reason)
	}
	const economy: Economy = {
		inj: {
			price,
			supply,
			staked,
			marketCap: price * supply,
			stakedShare: supply ? staked / supply : 0,
			apr: chain.value.apr,
			history: ok(history, 'INJ price history') ?? last?.inj.history ?? [],
		},
	}
	const tvlPart = ok(tvlNow, 'TVL') ?? last?.tvl
	if (tvlPart) economy.tvl = tvlPart
	const stablePart = ok(stableNow, 'stablecoins') ?? last?.stablecoins
	if (stablePart) economy.stablecoins = stablePart
	last = economy
	void writeData(FILE, economy)
	return economy
}

/** The answer: the copy from disk at once after a restart (refreshed behind it), then every 30 minutes; INJ's price is the current one. */
export async function getEconomy(): Promise<Economy> {
	await restored
	const next = swr('stats:economy', TTL, load)
	// swr's first call waits for its load: the saved copy is served meanwhile. After that, `last` is swr's own value.
	if (last) next.catch(() => {})
	const economy = last ?? (await next)
	const price = (await getPrices().catch(() => undefined))?.inj
	return price ? { ...economy, inj: { ...economy.inj, price, marketCap: price * economy.inj.supply } } : economy
}
