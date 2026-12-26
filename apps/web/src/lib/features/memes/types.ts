// The memes API's shapes (/api/memes), mirrored from apps/api/src/lib/memes/types.ts: keep the two in step.
import type { Hex } from '$lib/wallet/wallet.svelte'

export type Launchpad = 'sprout' | 'runup'

/** One meme coin on a launchpad. Prices are quote per whole token, as decimal strings. */
export type MemeLaunch = {
	/** 'sprout:<core>:<onchainId>' or 'runup:<factory index>'. */
	id: string
	launchpad: Launchpad
	token: Hex
	/** Bank denom: 'erc20:0x…', or the tokenfactory denom of a legacy sprout launch. */
	denom: string
	symbol: string
	name: string
	image?: string
	description?: string
	links?: { twitter?: string; telegram?: string; website?: string }
	creator: Hex
	/** ISO time. Missing only for a runup coin while the server reads runup's history, after its first start. */
	createdAt?: string
	quote: { denom: string; symbol: string; decimals: number }
	/** Quote per whole token; '0' when unknown (e.g. a graduated coin whose pool can't be read). */
	price: string
	priceUsd?: number
	mcapUsd?: number
	/** 0–100. */
	progressPct: number
	phase: 'presale' | 'curve' | 'graduated' | 'other'
	graduatedTo?: 'choice' | 'in-place' | 'choice-cosmwasm'
	volume24hUsd?: number
	holders?: number
	tradeFeeBps: number
	/** Runup: the treasury's perp thesis. */
	perp?: { ticker: string; side: 'long' | 'short'; leverage: number }
	siteUrl: string
	/** Set when the launchpad marks the coin as fake, as a copy of another token, or flags it (sprout.fun); `text` says why. */
	warning?: { kind: 'fake' | 'copy' | 'flagged'; text: string }
	/** Fraction (0.05 = +5%); missing when nothing traded in 24 h. */
	change24h?: number
	/** Its price's course, oldest first, in the quote (at most 40 points). */
	spark?: number[]
	/** Accounts that traded it in 24 h (sprout). */
	traders24h?: number
	/** ISO time of its last trade, where known (sprout: its curve trades; runup: within 24 h). */
	lastTradeAt?: string
}

export type MemeTrade = { time: number; side: 'buy' | 'sell'; trader: Hex; tokenAmount: string; quoteAmount: string; txHash: Hex }

export type MemeLaunchDetail = MemeLaunch & {
	/** Newest first, at most 50; missing when they couldn't be read. */
	trades?: MemeTrade[]
	/** The contract trades go to: sprout's LaunchpadCore, or the runup coin's market. */
	contract: Hex
	/** Quote raised so far and the graduation target, decimal strings (curve phase only). */
	raised?: { current: string; target: string }
}

/** A trade on any sprout coin, for the list's ticker. */
export type MemeRecentTrade = MemeTrade & {
	/** Its value in USD, when the quote's rate is known. */
	quoteUsd?: number
	quoteSymbol: string
	coin: { id: string; symbol: string; name: string; image?: string }
}

/** One holder: `share` a fraction of the supply, `amount` whole tokens. */
export type MemeHolder = { address: Hex; share: number; amount: string; tag?: 'creator' | 'curve' | 'pool' }
/** A coin's biggest holders. `missing`: the fraction of the supply whose holders the server is still looking for. */
export type MemeHolders = { holders: MemeHolder[]; missing?: number }

export type MemeCandle = { time: number; open: string; high: string; low: string; close: string; volume: string }
export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d'
export type ListSort = 'newest' | 'volume' | 'mcap' | 'graduating'
export type ListSource = 'all' | 'sprout' | 'runup'
export type ListPhase = 'graduated'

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

export const LAUNCHPAD_NAME: Record<Launchpad, string> = { sprout: 'sprout.fun', runup: 'runup.fun' }

/** Short badge labels for a launchpad's warning. */
export const WARNING_LABEL: Record<NonNullable<MemeLaunch['warning']>['kind'], string> = { fake: 'Fake', copy: 'Copycat', flagged: 'Flagged' }
