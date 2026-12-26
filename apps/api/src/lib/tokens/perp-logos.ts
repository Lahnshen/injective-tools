// Logos of what perps trade and no token list has (BTC, gold, shares): TrueCurrent's market list names one for each. The
// list is 650 KB, so the web app asks here for the few symbols it shows.
import { cached } from '../cache'
import { getJson } from '../http'

const MARKETS = 'https://bff-api.injective.network/api/v1/derivative/markets/tc'
const TTL = 6 * 3_600_000
const STALE = 7 * 24 * 3_600_000

type Listed = { data?: { baseToken?: { symbol?: string; logo?: string | null } }[] }

const logos = () =>
	cached(
		'perp-logos',
		TTL,
		async () => {
			const { data } = await getJson<Listed>(MARKETS)
			if (!data?.length) throw new Error('TrueCurrent listed no markets')
			const bySymbol = new Map<string, string>()
			for (const { baseToken } of data) if (baseToken?.symbol && baseToken.logo?.startsWith('https://')) bySymbol.set(baseToken.symbol, baseToken.logo)
			return bySymbol
		},
		STALE,
	)

/** The logo of each of these symbols that has one. */
export async function perpLogos(symbols: string[]): Promise<Record<string, string>> {
	const known = await logos()
	return Object.fromEntries(symbols.flatMap((s) => (known.has(s) ? [[s, known.get(s)!]] : [])))
}
