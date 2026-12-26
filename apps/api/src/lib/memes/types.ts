// The memes API's shapes (/api/memes). apps/web/src/lib/features/memes/types.ts mirrors them: keep the two in step.

export type Hex = `0x${string}`
export type Launchpad = 'sprout' | 'runup'

/** One meme coin on a launchpad, whatever the launchpad. Amounts are decimal strings; prices are quote per whole token. */
export type MemeLaunch = {
	/** 'sprout:<core>:<onchainId>' or 'runup:<factory index>'. */
	id: string
	launchpad: Launchpad
	/** The coin's ERC-20 (checksummed). */
	token: Hex
	/** Its bank denom: 'erc20:0x…', or the tokenfactory denom of a legacy sprout launch. */
	denom: string
	symbol: string
	name: string
	image?: string
	description?: string
	links?: { twitter?: string; telegram?: string; website?: string }
	creator: Hex
	/** ISO time. Missing only for a runup coin while the server reads runup's history, after its first start. */
	createdAt?: string
	/** What the curve is priced in. */
	quote: { denom: string; symbol: string; decimals: number }
	/** Quote per token, decimal string. */
	price: string
	priceUsd?: number
	mcapUsd?: number
	/** 0–100 (100 once graduated). */
	progressPct: number
	phase: 'presale' | 'curve' | 'graduated' | 'other'
	graduatedTo?: 'choice' | 'in-place' | 'choice-cosmwasm'
	volume24hUsd?: number
	holders?: number
	tradeFeeBps: number
	/** Runup: the treasury's perp thesis (e.g. long INJ/USDC PERP at 2×). */
	perp?: { ticker: string; side: 'long' | 'short'; leverage: number }
	/** The coin's page on sprout.fun / runup.fun. */
	siteUrl: string
	/** Set when the launchpad marks the coin as fake, as a copy of another token, or flags it (sprout.fun); `text` says why. */
	warning?: { kind: 'fake' | 'copy' | 'flagged'; text: string }
	/** Price change over 24 h as a fraction (0.05 = +5%); left out when nothing traded in 24 h. */
	change24h?: number
	/** Its price's course, oldest first, in the quote (at most 40 points): a sparkline's line. Not for a coin that hasn't traded lately. */
	spark?: number[]
	/** How many accounts traded it in 24 h (sprout). */
	traders24h?: number
	/** ISO time of its last trade, where the source knows it cheaply (sprout: always; runup: within the last 24 h). */
	lastTradeAt?: string
}

export type MemeTrade = {
	/** Unix seconds. */
	time: number
	side: 'buy' | 'sell'
	trader: Hex
	/** Decimal strings in whole tokens / whole quote units. */
	tokenAmount: string
	quoteAmount: string
	txHash: Hex
}

export type MemeLaunchDetail = MemeLaunch & {
	/** Newest first, at most 50. Left out when they couldn't be read (a runup coin's, while the server reads runup's history). */
	trades?: MemeTrade[]
	/** The contract trades go to: sprout's LaunchpadCore, or the runup coin's market. */
	contract: Hex
	/** "X of Y <quote> to graduate": quote raised so far and the target, decimal strings (curve phase only). */
	raised?: { current: string; target: string }
}

/** A trade on any coin, for the list's ticker (GET /trades). */
export type MemeRecentTrade = MemeTrade & {
	/** What it was worth in USD, when the quote's rate is known. */
	quoteUsd?: number
	quoteSymbol: string
	coin: { id: string; symbol: string; name: string; image?: string }
}

/** One holder of a coin (GET /launch/:id/holders): `share` is a fraction of the supply, `amount` whole tokens. */
export type MemeHolder = { address: Hex; share: number; amount: string; tag?: 'creator' | 'curve' | 'pool' }
/** Its biggest holders. `missing`: the fraction of the supply whose holders this server is still looking for (runup). */
export type MemeHolders = { holders: MemeHolder[]; missing?: number }

export type MemeCandle = { time: number; open: string; high: string; low: string; close: string; volume: string }

export const CANDLE_INTERVALS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 } as const
export type CandleInterval = keyof typeof CANDLE_INTERVALS

/** What $lib/features/memes/curves.ts needs to quote and trade a coin on its curve (see CurveVenue there). */
export type CurveVenue = {
	launchpad: Launchpad
	token: Hex
	quoteDenom: string
	tradable: boolean
	/** 'choice' / 'choice-cosmwasm' (sprout: not tradable here any more), or 'in-place' (runup: same market, still tradable). */
	graduatedTo?: string
	tradeFeeBps: number
	/** The MemeLaunch id. */
	launchId: string
	/** The contract trades go to: sprout's LaunchpadCore, or the runup coin's market. */
	contract: Hex
	/** Sprout only: the launch id on its core (decimal string). */
	curveId?: string
	/** The quote asset's ERC-20 (wINJ for INJ-quoted sprout launches). */
	quoteToken: Hex
	quoteDecimals: number
	quoteSymbol: string
	/** Sprout INJ-quoted launches: buyNative/sellNative with native INJ. */
	nativeQuote: boolean
}

export type MemeHolding = {
	launchId: string
	launchpad: Launchpad
	token: Hex
	denom: string
	symbol: string
	name: string
	image?: string
	/** Base units (18 decimals). */
	amount: string
	valueUsd?: number
}

export type ListSort = 'newest' | 'volume' | 'mcap' | 'graduating'
/** 'graduated': graduated coins only (sorted as asked). */
export type ListPhase = 'graduated'
export type ListPage = { items: MemeLaunch[]; total?: number }
