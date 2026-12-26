// Orders on the exchange module: the account's open orders and fills (indexer), and the messages that place and cancel
// them. Every order placed here trades from the default subaccount (nonce 0), which on exchange v2 uses the bank balance
// directly; the account may have others.
import {
	getDefaultSubaccountId,
	MsgBatchCancelDerivativeOrders,
	MsgBatchCancelSpotOrders,
	MsgCancelDerivativeOrder,
	MsgCancelSpotOrder,
	MsgCreateDerivativeLimitOrder,
	MsgCreateDerivativeMarketOrder,
	MsgCreateSpotLimitOrder,
	MsgCreateSpotMarketOrder,
	OrderTypeMap,
	type Msgs,
} from '@injectivelabs/sdk-ts'
import { indexerAccount, indexerDerivatives, indexerSpot } from '$lib/injective/clients'
import { BigNumber, big, chainMargin, chainPrice, chainQuantity, humanPrice, humanQuantity, humanQuote, toTick, ZERO } from './math'
import type { Market, MarketKind } from './markets'

export type Side = 'buy' | 'sell'

export type OpenOrder = {
	hash: string
	market: Market
	subaccountId: string
	side: Side
	postOnly: boolean
	reduceOnly: boolean
	price: BigNumber
	quantity: BigNumber
	unfilled: BigNumber
	/** Perps: the margin the order holds, in quote (0 for reduce-only and spot orders). */
	margin: BigNumber
	createdAt: number
}

/**
 * One of the account's fills; `fee` is in quote. `venue` 'rfq': a synthetic trade, settled by a contract instead of
 * matched on the orderbook (TrueCurrent's RFQ contract settles every RFQ fill this way).
 */
export type AccountFill = { id: string; market: Market; side: Side; price: BigNumber; quantity: BigNumber; fee: BigNumber; at: number; liquidation: boolean; venue: 'rfq' | 'book' }

export const defaultSubaccount = (address: string) => getDefaultSubaccountId(address)

const SUBACCOUNTS_FOR_MS = 5 * 60_000
const MAX_SUBACCOUNTS = 10
let subaccounts: { address: string; at: number; ids: Promise<string[]> } | undefined

/**
 * The subaccounts the account ever traded from, the default one first: a second trading account on Helix or a bot has its
 * own. Asked again after five minutes; the default one alone when the indexer doesn't answer.
 */
export function subaccountsOf(address: string): Promise<string[]> {
	if (subaccounts?.address === address && Date.now() - subaccounts.at < SUBACCOUNTS_FOR_MS) return subaccounts.ids
	const first = defaultSubaccount(address)
	const asked = {
		address,
		at: Date.now(),
		ids: indexerAccount.fetchSubaccountsList(address).then(
			(ids) => [first, ...ids.filter((id) => id !== first)].slice(0, MAX_SUBACCOUNTS),
			() => {
				asked.at = 0
				return [first]
			},
		),
	}
	subaccounts = asked
	return asked.ids
}

// The indexer's order sides: 'buy', 'sell', 'buy_po', 'sell_po', 'stop_sell'…
const sideOf = (orderSide: string): Side => (orderSide.includes('sell') ? 'sell' : 'buy')

const ORDERS_PAGE = 100
// Market makers keep hundreds of orders open (one mainnet account has close to 400 spot orders): read them all, up to this.
const MAX_ORDERS = 1000

/** Every page of an indexer order list (first page, then the rest in parallel), without duplicates. */
async function allOrders<T extends { orderHash: string }>(load: (skip: number) => Promise<{ orders: T[]; pagination: { total: number } }>): Promise<T[]> {
	const first = await load(0)
	const total = Math.min(first.pagination.total, MAX_ORDERS)
	const pages: Promise<{ orders: T[] }>[] = []
	for (let skip = ORDERS_PAGE; skip < total; skip += ORDERS_PAGE) pages.push(load(skip))
	// Orders fill and move between page reads: the same order can come back on two pages.
	const byHash = new Map<string, T>()
	for (const o of [...first.orders, ...(await Promise.all(pages)).flatMap((p) => p.orders)]) byHash.set(o.orderHash, o)
	return [...byHash.values()]
}

/**
 * The account's open orders (all subaccounts) on markets of these kinds (default: spot and perps), newest first. Orders on
 * unknown markets are left out.
 */
export async function fetchOpenOrders(address: string, markets: Map<string, Market>, kinds: MarketKind[] = ['spot', 'perp']): Promise<OpenOrder[]> {
	const ids = await subaccountsOf(address)
	const ofEach = async <T>(load: (subaccountId: string) => Promise<T[]>) => (await Promise.all(ids.map(load))).flat()
	const [spot, derivative] = await Promise.all([
		kinds.includes('spot') ? ofEach((subaccountId) => allOrders((skip) => indexerSpot.fetchOrders({ subaccountId, pagination: { limit: ORDERS_PAGE, skip } }))) : [],
		kinds.includes('perp') ? ofEach((subaccountId) => allOrders((skip) => indexerDerivatives.fetchOrders({ subaccountId, pagination: { limit: ORDERS_PAGE, skip } }))) : [],
	])
	const orders: OpenOrder[] = []
	for (const o of spot) {
		const m = markets.get(o.marketId)
		if (!m) continue
		orders.push({
			hash: o.orderHash,
			market: m,
			subaccountId: o.subaccountId,
			side: sideOf(o.orderSide),
			postOnly: o.orderSide.endsWith('_po'),
			reduceOnly: false,
			price: humanPrice(m, o.price),
			quantity: humanQuantity(m, o.quantity),
			unfilled: humanQuantity(m, o.unfilledQuantity),
			margin: ZERO,
			createdAt: o.createdAt,
		})
	}
	for (const o of derivative) {
		const m = markets.get(o.marketId)
		if (!m || o.isConditional) continue
		orders.push({
			hash: o.orderHash,
			market: m,
			subaccountId: o.subaccountId,
			side: sideOf(o.orderSide),
			// Derivative orders keep 'buy_po' / 'sell_po' in orderType; orderSide is only 'buy' or 'sell'.
			postOnly: o.orderType.endsWith('_po'),
			reduceOnly: o.isReduceOnly,
			price: humanPrice(m, o.price),
			quantity: humanQuantity(m, o.quantity),
			unfilled: humanQuantity(m, o.unfilledQuantity),
			margin: humanQuote(m, o.margin),
			createdAt: o.createdAt,
		})
	}
	return orders.sort((a, b) => b.createdAt - a.createdAt)
}

/** A take profit or stop loss resting on a perp position (a conditional order): what it closes and at what price. */
export type TriggerOrder = {
	hash: string
	market: Market
	subaccountId: string
	kind: 'tp' | 'sl'
	/** A buy closes a short; a sell, a long. */
	side: Side
	triggerPrice: BigNumber
	/** The worst price it may fill at once triggered. */
	price: BigNumber
	quantity: BigNumber
	createdAt: number
}

/**
 * The account's take profit and stop loss orders on perps (all subaccounts), newest first: the conditional orders
 * fetchOpenOrders leaves out. Only take_* and stop_* orders on known markets.
 */
export async function fetchTriggers(address: string, markets: Map<string, Market>): Promise<TriggerOrder[]> {
	const ids = await subaccountsOf(address)
	const raw = (await Promise.all(ids.map((subaccountId) => allOrders((skip) => indexerDerivatives.fetchOrders({ subaccountId, isConditional: true, pagination: { limit: ORDERS_PAGE, skip } }))))).flat()
	const out: TriggerOrder[] = []
	for (const o of raw) {
		const m = markets.get(o.marketId)
		const kind = o.orderType.startsWith('take') ? 'tp' : o.orderType.startsWith('stop') ? 'sl' : undefined
		if (!m || !kind || !o.isConditional) continue
		out.push({
			hash: o.orderHash,
			market: m,
			subaccountId: o.subaccountId,
			kind,
			side: o.orderType.endsWith('buy') ? 'buy' : 'sell',
			triggerPrice: humanPrice(m, o.triggerPrice),
			price: humanPrice(m, o.price),
			quantity: humanQuantity(m, o.quantity),
			createdAt: o.createdAt,
		})
	}
	return out.sort((a, b) => b.createdAt - a.createdAt)
}

/** The account's last fills (all subaccounts) on markets of these kinds (default: spot and perps), newest first. */
export async function fetchFills(address: string, markets: Map<string, Market>, limit = 50, kinds: MarketKind[] = ['spot', 'perp']): Promise<AccountFill[]> {
	const params = { accountAddress: address, pagination: { limit } }
	const none = { trades: [] }
	const [spot, derivative] = await Promise.all([
		kinds.includes('spot') ? indexerSpot.fetchTrades(params) : none,
		kinds.includes('perp') ? indexerDerivatives.fetchTrades(params) : none,
	])
	const fills: AccountFill[] = []
	for (const t of spot.trades) {
		const m = markets.get(t.marketId)
		if (m)
			fills.push({
				id: t.tradeId,
				market: m,
				side: t.tradeDirection === 'sell' ? 'sell' : 'buy',
				price: humanPrice(m, t.price),
				quantity: humanQuantity(m, t.quantity),
				fee: humanQuote(m, t.fee),
				at: t.executedAt,
				liquidation: false,
				venue: 'book',
			})
	}
	for (const t of derivative.trades) {
		const m = markets.get(t.marketId)
		if (m)
			fills.push({
				id: t.tradeId,
				market: m,
				side: t.tradeDirection === 'sell' || t.tradeDirection === 'short' ? 'sell' : 'buy',
				price: humanPrice(m, t.executionPrice),
				quantity: humanQuantity(m, t.executionQuantity),
				fee: humanQuote(m, t.fee),
				at: t.executedAt,
				liquidation: t.isLiquidation,
				// The indexer says 'synthetic', a value sdk-ts's TradeExecutionType doesn't list.
				venue: (t.tradeExecutionType as string) === 'synthetic' ? 'rfq' : 'book',
			})
	}
	return fills.sort((a, b) => b.at - a.at).slice(0, limit)
}

// --- Prices -------------------------------------------------------------------------------------------------------

/**
 * The worst price a market order accepts: the best opposite level moved by the max slippage, rounded to the tick away
 * from the book (up for buys, down for sells), so the order never fills beyond the slippage.
 */
export function worstPrice(m: Market, isBuy: boolean, best: BigNumber, slippageBps: number): BigNumber {
	const factor = big(10_000 + (isBuy ? slippageBps : -slippageBps)).div(10_000)
	const price = toTick(best.times(factor), m.priceTick, isBuy ? 'up' : 'down')
	return price.gt(0) ? price : m.priceTick
}

// --- Messages ---------------------------------------------------------------------------------------------------------

export type OrderInput = {
	address: string
	isBuy: boolean
	type: 'market' | 'limit'
	/** Limit price, or the worst price for a market order. Human, on the tick. */
	price: BigNumber
	/** Human, on the tick. */
	quantity: BigNumber
	postOnly?: boolean
	/** Perps: the margin in quote; 0 makes the order reduce-only. */
	margin?: BigNumber
	/** Default: the default subaccount. */
	subaccountId?: string
}

const orderType = (isBuy: boolean, postOnly: boolean) =>
	postOnly ? (isBuy ? OrderTypeMap.BUY_PO : OrderTypeMap.SELL_PO) : isBuy ? OrderTypeMap.BUY : OrderTypeMap.SELL

/**
 * The message for an order: MsgCreateSpotMarketOrder / MsgCreateSpotLimitOrder, or MsgCreateDerivativeMarketOrder /
 * MsgCreateDerivativeLimitOrder with its margin. Fees go to the trader's own address (the fee recipient's share).
 */
export function orderMsg(m: Market, o: OrderInput): Msgs {
	const common = {
		marketId: m.id,
		subaccountId: o.subaccountId ?? defaultSubaccount(o.address),
		injectiveAddress: o.address,
		feeRecipient: o.address,
		orderType: orderType(o.isBuy, o.type === 'limit' && !!o.postOnly),
		price: chainPrice(m, o.price),
		quantity: chainQuantity(m, o.quantity),
	}
	if (m.kind === 'spot') return o.type === 'market' ? MsgCreateSpotMarketOrder.fromJSON(common) : MsgCreateSpotLimitOrder.fromJSON(common)
	const perp = { ...common, margin: chainMargin(m, o.margin ?? ZERO) }
	return o.type === 'market' ? MsgCreateDerivativeMarketOrder.fromJSON(perp) : MsgCreateDerivativeLimitOrder.fromJSON(perp)
}

export function cancelMsg(order: OpenOrder, address: string): Msgs {
	const params = { marketId: order.market.id, subaccountId: order.subaccountId, injectiveAddress: address, orderHash: order.hash }
	return order.market.kind === 'spot' ? MsgCancelSpotOrder.fromJSON(params) : MsgCancelDerivativeOrder.fromJSON(params)
}

/** One batch cancel per kind of market: MsgBatchCancelSpotOrders and/or MsgBatchCancelDerivativeOrders. */
export function cancelAllMsgs(orders: OpenOrder[], address: string): Msgs[] {
	const ref = (o: OpenOrder) => ({ marketId: o.market.id, subaccountId: o.subaccountId, orderHash: o.hash })
	const spot = orders.filter((o) => o.market.kind === 'spot').map(ref)
	const perp = orders.filter((o) => o.market.kind === 'perp').map(ref)
	const msgs: Msgs[] = []
	if (spot.length) msgs.push(MsgBatchCancelSpotOrders.fromJSON({ injectiveAddress: address, orders: spot }))
	if (perp.length) msgs.push(MsgBatchCancelDerivativeOrders.fromJSON({ injectiveAddress: address, orders: perp }))
	return msgs
}

/** What an open order holds: quote for buys and perp margin, base for spot sells (human amounts). */
export function lockedFunds(o: OpenOrder): { denom: string; amount: BigNumber } {
	const m = o.market
	if (m.kind === 'perp') return { denom: m.quoteDenom, amount: o.quantity.gt(0) ? o.margin.times(o.unfilled).div(o.quantity) : ZERO }
	if (o.side === 'buy') return { denom: m.quoteDenom, amount: o.unfilled.times(o.price) }
	return { denom: m.baseDenom!, amount: o.unfilled }
}
