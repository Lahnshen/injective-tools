// Histories from Helix spot markets: the closes of chronos' candles, for tokens with an active market quoted in USDC,
// USDT or INJ.
import { INDEXER } from '../../config'
import { getJson, lcd } from '../http'
import type { Registry } from '../tokens/registry'
import { swr } from '../tokens/util'
import { batcher } from './batch'
import { clean, type Point, type Range } from './grid'

const CHRONOS = `${INDEXER}/api/chronos/v1/market/history`

/** Candle minutes per range (chronos has 1, 5, 15, 30, 60, 120, 240, 720 and 1440). */
const RESOLUTION: Record<Range, number> = { '1d': 30, '7d': 120, '30d': 720, '90d': 1440, '1y': 1440 }
/** Candles per range: a few more than the range holds. Chronos counts back over candles, so gaps only reach further. */
const COUNTBACK: Record<Range, number> = { '1d': 50, '7d': 86, '30d': 62, '90d': 92, '1y': 367 }
/** Markets per chronos request. */
const MAX_MARKETS = 40

export type Market = { id: string; quote: string }

/** Active spot markets, per base denom: those quoted in a dollar stablecoin first, then those quoted in INJ. */
function marketsByBase(markets: { market_id: string; base_denom: string; quote_denom: string }[], stables: Set<string>): Map<string, Market[]> {
	const out = new Map<string, Market[]>()
	for (const m of markets) {
		if (!stables.has(m.quote_denom) && m.quote_denom !== 'inj') continue
		const list = out.get(m.base_denom) ?? []
		list.push({ id: m.market_id, quote: m.quote_denom })
		out.set(m.base_denom, list)
	}
	for (const list of out.values()) list.sort((a, b) => Number(a.quote === 'inj') - Number(b.quote === 'inj'))
	return out
}

/** The registry's verified USDT and USDC denoms, as prices.ts takes them. */
const stablesOf = (registry: Registry) =>
	new Set(registry.tokens.filter((t) => t.verified && (t.symbol === 'USDT' || t.symbol === 'USDC')).map((t) => t.denom))

/** marketsByBase of the chain's active spot markets, refreshed hourly. */
export const helixMarkets = (registry: Registry) =>
	swr('history:helix-markets', 3600_000, async () => {
		const res = await lcd<{ markets: { market_id: string; base_denom: string; quote_denom: string }[] }>('/injective/exchange/v1beta1/spot/markets?status=Active', 20_000)
		return marketsByBase(res.markets, stablesOf(registry))
	})

type Candles = { marketID: string; t?: number[]; c?: number[] }

function fetcher(range: Range) {
	const resolution = RESOLUTION[range]
	return batcher(async (ids: string[]) => {
		const query = ids.map((id) => `marketIDs=${id}`).join('&')
		const res = await getJson<Candles[]>(`${CHRONOS}?${query}&resolution=${resolution}&countback=${COUNTBACK[range]}`, {}, 8_000)
		const now = Date.now()
		const out = new Map<string, Point[]>()
		for (const { marketID, t = [], c = [] } of Array.isArray(res) ? res : []) {
			// A candle is stamped with its opening time; its close is the price at its end, or now for the one still open.
			out.set(marketID, clean(t.map((open, i) => [Math.min((open + resolution * 60) * 1000, now), Number(c[i])])))
		}
		return out
	}, MAX_MARKETS)
}

const fetchers = new Map<Range, ReturnType<typeof fetcher>>()

/** The market's closes over the range, in its quote token (empty when it had no trades); throws when chronos can't be read. */
export async function marketHistory(marketId: string, range: Range): Promise<Point[]> {
	let fetch = fetchers.get(range)
	if (!fetch) fetchers.set(range, (fetch = fetcher(range)))
	return (await fetch(marketId)) ?? []
}
