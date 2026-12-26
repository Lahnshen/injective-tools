// Histories from DefiLlama's coin charts, by the CoinGecko id InjectiveLabs' token list gives a denom.
import { getJson } from '../http'
import { isContractAddress } from '../address'
import { USDC_DENOM } from '../memes/constants'
import { swr } from '../tokens/util'
import { batcher } from './batch'
import { clean, RANGES, type Point, type Range } from './grid'

const LIST_URL = 'https://raw.githubusercontent.com/InjectiveLabs/injective-lists/master/json/tokens/mainnet.json'
const LLAMA = 'https://coins.llama.fi/chart'

/** Ids the list may lack or get wrong for the tokens everything else is priced in. */
const KNOWN: Record<string, string> = {
	inj: 'injective-protocol',
	[USDC_DENOM]: 'usd-coin',
	peggy0xdAC17F958D2ee523a2206206994597C13D831ec7: 'tether',
}

/** denom → CoinGecko id, from the list (about 270 of its 6,671 entries have one), refreshed daily. */
export const geckoIds = () =>
	swr('history:gecko-ids', 24 * 3600_000, async () => {
		const entries = await getJson<{ denom?: string; tokenType?: string; coinGeckoId?: string }[]>(LIST_URL, {}, 30_000)
		const ids = new Map<string, string>()
		for (const e of entries) {
			if (!e.denom || typeof e.coinGeckoId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(e.coinGeckoId)) continue
			// The list names a CW20 by its contract address; the app's denom for it is 'cw20:<address>'.
			ids.set(e.tokenType === 'cw20' && isContractAddress(e.denom) ? `cw20:${e.denom}` : e.denom, e.coinGeckoId)
		}
		for (const [denom, id] of Object.entries(KNOWN)) ids.set(denom, id)
		return ids
	})

/** DefiLlama's period and search width (seconds either side of each time) for each range. */
const PERIOD: Record<Range, string> = { '1d': '30m', '7d': '2h', '30d': '8h', '90d': '1d', '1y': '3d' }

/** DefiLlama refuses a request for more than 500 points in all (coins × span). */
const MAX_POINTS = 500

type Chart = { coins?: Record<string, { prices?: { timestamp: number; price: number }[] }> }

function fetcher(range: Range) {
	const { stepMs, points } = RANGES[range]
	return batcher(async (ids: string[]) => {
		const last = Math.floor(Date.now() / stepMs) * stepMs
		const start = (last - (points - 1) * stepMs) / 1000
		const coins = ids.map((id) => `coingecko:${id}`).join(',')
		const url = `${LLAMA}/${coins}?start=${start}&span=${points}&period=${PERIOD[range]}&searchWidth=${stepMs / 2000}`
		// A query DefiLlama has not answered before can take over 15 s (then its CDN has it); the answer doesn't wait that long,
		// but the cache is filled for the next one.
		const res = await getJson<Chart>(url, {}, 25_000)
		const out = new Map<string, Point[]>()
		for (const id of ids) {
			const prices = res.coins?.[`coingecko:${id}`]?.prices ?? []
			out.set(id, clean(prices.map((p) => [p.timestamp * 1000, Number(p.price)])))
		}
		return out
	}, Math.floor(MAX_POINTS / points))
}

const fetchers = new Map<Range, ReturnType<typeof fetcher>>()

/** The coin's prices over the range (empty when DefiLlama has none); throws when DefiLlama can't be read. */
export async function geckoHistory(id: string, range: Range): Promise<Point[]> {
	let fetch = fetchers.get(range)
	if (!fetch) fetchers.set(range, (fetch = fetcher(range)))
	return (await fetch(id)) ?? []
}
