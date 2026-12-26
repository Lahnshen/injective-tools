// /api/stats/trading: Helix's perps and spot markets, in USD: the last 24 h (refreshed every 5 minutes), daily volume
// over up to 180 days (every hour, kept on disk) and open interest. The indexer counts volume in each market's quote
// token: dollars count as they are, INJ at its price (in the history: that day's), any other quote at today's price.
import { INDEXER } from '../../config'
import { cached } from '../cache'
import { getJson } from '../http'
import { readData, writeData } from '../store'
import { getPrices } from '../tokens/prices'
import { swr } from '../tokens/util'
import { getEconomy } from './economy'
import { DAY, dayStart } from './series'
import type { Point, TopMarket, Trading, Volume } from './types'

type Family = 'derivative' | 'spot'
type Market = { id: string; ticker: string; quoteDenom: string; quoteSymbol: string; baseDenom?: string }
type IndexerMarket = { marketId: string; ticker: string; quoteDenom: string; baseDenom?: string; quoteTokenMeta?: { symbol?: string } | null }
type Summary = { marketId: string; volume: number; price: number; change: number }
type History = { marketID: string; t?: number[]; v?: number[] }

const HOUR = 3_600_000
const DAY_TTL = 5 * 60_000
const HISTORY_TTL = HOUR
const HISTORY_DAYS = 180
/** Market ids per request: the history endpoint takes up to 200; open interest took all 363 perps at once (checked). */
const IDS_PER_CALL = 200
const TOP = 15
const FILE = 'stats-volume.json'

/** Quote tokens that are dollars. */
const isDollar = (symbol: string) => /^(USD|DAI$)/i.test(symbol)

const markets = (family: Family) =>
	cached(`stats:markets:${family}`, HOUR, async (): Promise<Market[]> => {
		const res = await getJson<{ markets?: IndexerMarket[] }>(`${INDEXER}/api/exchange/${family}/v1/markets?marketStatus=active`)
		return (res.markets ?? []).map((m) => ({
			id: m.marketId,
			ticker: m.ticker,
			quoteDenom: m.quoteDenom,
			quoteSymbol: m.quoteTokenMeta?.symbol ?? '',
			...(m.baseDenom && { baseDenom: m.baseDenom }),
		}))
	})

/** USD per quote token: 1 for dollars, else `injPrice` for INJ or the token's price now; undefined when unknown. */
export function quoteUsd(m: Pick<Market, 'quoteDenom' | 'quoteSymbol'>, prices: Record<string, number>, injPrice = prices.inj): number | undefined {
	if (isDollar(m.quoteSymbol)) return 1
	return m.quoteDenom === 'inj' ? injPrice : prices[m.quoteDenom]
}

const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))
const idsQuery = (ids: string[]) => ids.map((id) => `marketIDs=${id}`).join('&')

// --- The last 24 h ------------------------------------------------------------------------------------------------------

type DayFigures = Omit<Volume, 'history'> & { openInterest?: number }

/**
 * Open interest in USD, one side. The indexer's number counts both sides: for market 0x221f…31d6 it answered 127.74
 * while its positions were 63.87 long and 63.87 short (checked 2026-12-25), so it is halved, as the chain's is in
 * apps/web's trade/markets.ts.
 */
async function openInterest(list: Market[], summaries: Map<string, Summary>, prices: Record<string, number>): Promise<number> {
	const byId = new Map(list.map((m) => [m.id, m]))
	let total = 0
	for (const ids of chunks(list.map((m) => m.id), IDS_PER_CALL)) {
		const res = await getJson<{ openInterests?: { marketId: string; openInterest: string }[] }>(`${INDEXER}/api/exchange/derivative/v1/openInterest?${idsQuery(ids)}`)
		for (const o of res.openInterests ?? []) {
			const m = byId.get(o.marketId)
			const price = summaries.get(o.marketId)?.price
			const usd = m && quoteUsd(m, prices)
			const qty = Number(o.openInterest)
			if (usd && price && Number.isFinite(qty)) total += (qty / 2) * price * usd
		}
	}
	return total
}

async function dayFigures(family: Family, prices: Record<string, number>): Promise<DayFigures> {
	const [list, rows] = await Promise.all([markets(family), getJson<Summary[]>(`${INDEXER}/api/chronos/v1/${family}/market_summary_all?resolution=24h`)])
	const summaries = new Map(rows.map((s) => [s.marketId, s]))
	const traded: TopMarket[] = []
	for (const m of list) {
		const s = summaries.get(m.id)
		const usd = quoteUsd(m, prices)
		if (!s || !usd || !(s.volume > 0)) continue
		traded.push({
			id: m.id,
			ticker: m.ticker,
			...(m.baseDenom && { denom: m.baseDenom }),
			volume: s.volume * usd,
			...(Number.isFinite(s.change) && { change: s.change / 100 }),
			...(Number.isFinite(s.price) && { price: s.price }),
		})
	}
	traded.sort((a, b) => b.volume - a.volume)
	const figures: DayFigures = { day: traded.reduce((a, t) => a + t.volume, 0), markets: traded.length, top: traded.slice(0, TOP) }
	if (family === 'derivative') {
		try {
			figures.openInterest = await openInterest(list, summaries, prices)
		} catch (err) {
			console.warn('stats: open interest failed:', err instanceof Error ? err.message : err)
		}
	}
	return figures
}

// --- Daily volume -------------------------------------------------------------------------------------------------------

type Saved = { version: 1; perps: Point[]; spot: Point[] }

/**
 * Adds a market's daily volumes (quote token) into `byDay` (USD), for the days from `from` up to the day still running
 * (left out). A market's last 180 candles go back further than 180 days when it didn't trade every day.
 */
export function addHistory(byDay: Map<number, number>, h: History, usdOn: (day: number) => number | undefined, from: number, today: number) {
	const t = h.t ?? []
	const v = h.v ?? []
	for (let i = 0; i < t.length; i++) {
		const day = t[i]! * 1000
		const usd = usdOn(day)
		if (day < from || day >= today || !usd || !Number.isFinite(v[i])) continue
		byDay.set(day, (byDay.get(day) ?? 0) + v[i]! * usd)
	}
}

async function familyHistory(family: Family, prices: Record<string, number>, injByDay: Map<number, number>): Promise<Point[]> {
	const list = await markets(family)
	const byId = new Map(list.map((m) => [m.id, m]))
	const today = dayStart(Date.now())
	const byDay = new Map<number, number>()
	// One call at a time: each answer is ~3 MB of JSON, parsed, added up and let go before the next.
	for (const ids of chunks(list.map((m) => m.id), IDS_PER_CALL)) {
		const rows = await getJson<History[]>(`${INDEXER}/api/chronos/v1/market/history?${idsQuery(ids)}&resolution=1440&countback=${HISTORY_DAYS}`, {}, 30_000)
		for (const h of rows) {
			const m = byId.get(h.marketID)
			if (!m) continue
			addHistory(byDay, h, (day) => quoteUsd(m, prices, injByDay.get(day) ?? prices.inj), today - HISTORY_DAYS * DAY, today)
		}
	}
	return [...byDay].sort((a, b) => a[0] - b[0])
}

let last: Saved | undefined
const restored = readData<Saved>(FILE).then((saved) => {
	if (saved?.version === 1 && Array.isArray(saved.perps) && Array.isArray(saved.spot)) last ??= saved
})

async function loadHistory(): Promise<Saved> {
	const [prices, economy] = await Promise.all([getPrices(), getEconomy().catch(() => undefined)])
	const injByDay = new Map(economy?.inj.history ?? [])
	const perps = await familyHistory('derivative', prices, injByDay)
	const spot = await familyHistory('spot', prices, injByDay)
	last = { version: 1, perps, spot }
	void writeData(FILE, last)
	return last
}

/** The daily volumes: the copy from disk at once after a restart (refreshed behind it), then every hour. */
async function history(): Promise<Saved | undefined> {
	await restored
	const next = swr('stats:volume', HISTORY_TTL, loadHistory)
	// A failed refresh is logged by swr; the last copy goes on being served.
	next.catch(() => {})
	return last ?? next.catch(() => undefined)
}

// --- The answer ---------------------------------------------------------------------------------------------------------

async function build(): Promise<Trading> {
	const prices = await getPrices()
	const [perps, spot, h] = await Promise.all([dayFigures('derivative', prices), dayFigures('spot', prices), history()])
	return { perps: { ...perps, history: h?.perps ?? [] }, spot: { ...spot, history: h?.spot ?? [] }, updatedAt: Date.now() }
}

export const getTrading = () => cached('stats:trading', DAY_TTL, build)
