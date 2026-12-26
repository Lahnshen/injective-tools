// Two of the portfolio's sections: perps (open positions, and the margin that waits in orders) and spot limit orders (what
// they hold). What lies free in trading accounts is a section of its own: accounts.ts.
import { apiGet } from '$lib/api'
import { fmtAmount, fmtPrice, fmtUsd } from '$lib/format'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { loadTokens, tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
import type { Token } from '$lib/tokens/types'
import { BigNumber, quoteBase, ZERO } from './math'
import { marketUrl, perpUrl } from './links'
import { baseToken, fetchMarkets, pairName, quoteUsd, type Market } from './markets'
import { fetchOpenOrders, lockedFunds, type OpenOrder } from './orders'
import { fetchPositions, leverageLabel, type Position } from './positions'

/** "+$12.40", "−$3.10"; under a cent just that, its sign is the row's colour. */
const signedUsd = (usd: number) => (Math.abs(usd) < 0.01 ? fmtUsd(usd) : `${usd >= 0 ? '+' : '−'}${fmtUsd(Math.abs(usd))}`)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const byId = (markets: Market[]) => new Map(markets.map((m) => [m.id, m]))

/** How long the logos may hold the rows up. */
const LOGOS_MS = 3_000

/**
 * What each of these markets trades, as a token with its logo. Perps trade things no token list has (BTC, gold, shares):
 * the app's API knows their logos.
 */
async function traded(markets: Market[]): Promise<(m: Market) => Token> {
	const bases = new Map(markets.map((m) => [m.id, baseToken(m)]))
	const missing = [...new Set([...bases.values()].filter((t) => !t.logo).map((t) => t.symbol))].slice(0, 50)
	const logos = missing.length ? await apiGet<Record<string, string>>(`/tokens/perp-logos?symbols=${missing.map(encodeURIComponent).join(',')}`, {}, LOGOS_MS).catch(() => ({}) as Record<string, string>) : {}
	return (m) => {
		const token = bases.get(m.id)!
		return token.logo ? token : { ...token, logo: logos[token.symbol] }
	}
}

function positionRow(p: Position, token: Token): Holding {
	const perQuote = quoteUsd(p.market)
	const value = BigNumber.max(p.margin.plus(p.pnl), ZERO)
	const pnl = perQuote === undefined ? `${p.pnl.gte(0) ? '+' : ''}${fmtAmount(p.pnl.toNumber())} ${p.market.quoteSymbol}` : signedUsd(p.pnl.toNumber() * perQuote)
	return {
		id: `${p.subaccountId}:${p.market.id}`,
		label: pairName(p.market),
		badge: { text: `${p.isLong ? 'Long' : 'Short'} ${leverageLabel(p.leverage)}`, tone: p.isLong ? 'long' : 'short' },
		sublabel: `${fmtAmount(p.quantity.toNumber())} ${p.market.baseSymbol} at ${fmtPrice(p.entry.toNumber())}`,
		denom: p.market.quoteDenom,
		amount: quoteBase(p.market, value).toString(),
		token,
		usd: perQuote === undefined ? undefined : value.toNumber() * perQuote,
		detail: `PnL ${pnl}`,
		tone: p.pnl.gte(0) ? 'long' : 'short',
		href: perpUrl(p.market.id),
	}
}

/**
 * USD value of what an open order holds: quote at the quote's price; a spot sell's base at the base's own price (verified
 * tokens only, like the wallet). Never at the order's price: an ask far above the market (1 GF offered at 1,000,000 USDT)
 * would count as that much. Undefined when there is no price.
 */
function orderUsd(o: OpenOrder): number | undefined {
	const { denom, amount } = lockedFunds(o)
	if (denom === o.market.quoteDenom) {
		const perQuote = quoteUsd(o.market)
		return perQuote === undefined ? undefined : amount.toNumber() * perQuote
	}
	if (!tokenOf(denom).verified) return undefined
	return usdValue(denom, BigInt(amount.shiftedBy(o.market.baseDecimals).integerValue(BigNumber.ROUND_FLOOR).toFixed()))
}

/** One row per market: how many orders wait there, and what they hold. */
function orderRows(orders: OpenOrder[], tokenIn: (m: Market) => Token): Holding[] {
	const byMarket = new Map<Market, OpenOrder[]>()
	for (const o of orders) byMarket.set(o.market, [...(byMarket.get(o.market) ?? []), o])
	return [...byMarket].map(([market, list]) => {
		const priced = list.map(orderUsd).filter((usd) => usd !== undefined)
		const unpriced = list.length - priced.length
		return {
			id: `orders-${market.id}`,
			label: pairName(market),
			token: tokenIn(market),
			// What has a price counts; the rest is said, not counted as $0.
			usd: priced.length ? priced.reduce((sum, usd) => sum + usd, 0) : undefined,
			detail: `${plural(list.length, 'order')}${unpriced && priced.length ? `, ${unpriced} without a price` : ''}`,
			href: marketUrl(market),
		}
	})
}

const byValue = (a: Holding, b: Holding) => (b.usd ?? 0) - (a.usd ?? 0)

/** Open positions (margin and unrealized PnL), then the margin that waits in perp orders. */
export const perps: PortfolioProvider = async (address) => {
	const markets = byId(await fetchMarkets(['perp']))
	const [positions, orders] = await Promise.all([fetchPositions(address, markets), fetchOpenOrders(address, markets, ['perp'])])
	if (!positions.length && !orders.length) return null
	if (!tokens.loaded) await loadTokens() // the prices below: the list loads alongside these requests, not before them
	const tokenIn = await traded([...positions, ...orders].map((x) => x.market))
	const holdings = [...positions.map((p) => positionRow(p, tokenIn(p.market))).sort(byValue), ...orderRows(orders, tokenIn).sort(byValue)]
	return { key: 'trading', title: 'Perps', usd: worth(holdings), holdings, href: '/perps' }
}

/** What spot limit orders hold. */
export const limitOrders: PortfolioProvider = async (address) => {
	const markets = byId(await fetchMarkets(['spot']))
	const orders = await fetchOpenOrders(address, markets, ['spot'])
	if (!orders.length) return null
	if (!tokens.loaded) await loadTokens()
	const holdings = orderRows(orders, baseToken).sort(byValue)
	return { key: 'orders', title: 'Limit orders', usd: worth(holdings), holdings, href: '/swap?tab=limit' }
}
