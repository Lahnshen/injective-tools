// Pure mappings of sprout.fun API answers (price cards, holders, trades) to the memes API's shapes, kept apart from the
// fetching in sprout.ts so they can be tested.
import { getAddress } from 'viem'
import { TOKEN_DECIMALS } from './constants'
import { fromBase, ratio } from './num'
import type { Hex, MemeHolder, MemeLaunch, MemeRecentTrade, MemeTrade } from './types'

/** A price card (GET /launches/cards): `last` and `closes` are price wads (quote per token × 1e18, decimals-normalised). */
export type Card = { id: string; last: string | null; change24hPct: number | null; closes?: string[] | null; traders24h?: number | null }
/** A trade (GET /launches/{id}/trades, /trades/recent). `quoteUsd` there is the USD rate of one quote unit, not the trade's value. */
export type ApiTrade = { txHash: Hex; blockTime: string; trader: string; side: 'buy' | 'sell'; pairAmount: string; tokenAmount: string; launchId?: string; quoteUsd?: string | null }
/** A holder (GET /launches/{id}/holders). `kind` marks the launchpad's own addresses: 'launchpad' (the curve's escrow), 'vault' (the pool), 'burn'. */
export type ApiHolder = { address: string; balance: string; kind?: string | null }

const DAY_MS = 24 * 3600_000
export const SPARK_POINTS = 40

/**
 * What a card adds to a coin in a list: its 24 h change (a fraction despite sprout's name for it; left out when nothing
 * traded in 24 h, where sprout says 0), its recent closes for a sparkline (in the quote, at most 40, left out when there
 * are none) and how many traded it in 24 h.
 */
export function cardFields(card: Card | undefined, lastTradeAt: string | undefined, now = Date.now()): Pick<MemeLaunch, 'change24h' | 'spark' | 'traders24h'> {
	if (!card) return {}
	const out: Pick<MemeLaunch, 'change24h' | 'spark' | 'traders24h'> = {}
	const traders = typeof card.traders24h === 'number' && card.traders24h >= 0 ? card.traders24h : undefined
	if (traders !== undefined) out.traders24h = traders
	const last = lastTradeAt ? Date.parse(lastTradeAt) : NaN
	const tradedToday = (traders ?? 0) > 0 || (Number.isFinite(last) && now - last < DAY_MS)
	if (tradedToday && typeof card.change24hPct === 'number' && Number.isFinite(card.change24hPct)) out.change24h = card.change24hPct
	const closes = (card.closes ?? []).filter((c) => typeof c === 'string' && /^\d{1,60}$/.test(c))
	if (closes.length) out.spark = closes.slice(-SPARK_POINTS).map((c) => Number(fromBase(BigInt(c), 18)))
	return out
}

/** A trade of a launch whose quote has `quoteDecimals`, amounts as whole-unit decimal strings. */
export function tradeOf(t: ApiTrade, quoteDecimals: number): MemeTrade {
	return {
		time: Math.floor(Date.parse(t.blockTime) / 1000),
		side: t.side === 'sell' ? 'sell' : 'buy',
		trader: getAddress(t.trader),
		tokenAmount: fromBase(BigInt(t.tokenAmount), TOKEN_DECIMALS),
		quoteAmount: fromBase(BigInt(t.pairAmount), quoteDecimals),
		txHash: t.txHash,
	}
}

/** A trade for the list's ticker: the trade, its value in USD (amount × the quote's rate at the time) and its coin. */
export function recentTradeOf(t: ApiTrade, coin: MemeRecentTrade['coin'], quote: { symbol: string; decimals: number }): MemeRecentTrade {
	const trade = tradeOf(t, quote.decimals)
	const out: MemeRecentTrade = { ...trade, quoteSymbol: quote.symbol, coin }
	const rate = t.quoteUsd ? Number(t.quoteUsd) : NaN
	const usd = Number(trade.quoteAmount) * rate
	if (Number.isFinite(usd) && rate > 0) out.quoteUsd = usd
	return out
}

/** A holder: its share of the supply (a fraction) and what it is: the coin's creator, the curve's escrow, or its pool. */
export function holderOf(h: ApiHolder, creator: string, supplyRaw: bigint): MemeHolder {
	const balance = BigInt(h.balance)
	const address = getAddress(h.address)
	const holder: MemeHolder = { address, share: supplyRaw > 0n ? Number(ratio(balance, supplyRaw, 8)) : 0, amount: fromBase(balance, TOKEN_DECIMALS) }
	const tag = h.kind === 'launchpad' ? 'curve' : h.kind === 'vault' ? 'pool' : address.toLowerCase() === creator.toLowerCase() ? 'creator' : undefined
	if (tag) holder.tag = tag
	return holder
}
