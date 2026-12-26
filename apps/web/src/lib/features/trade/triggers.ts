// Take profit and stop loss on a perp position: trigger orders of the exchange module. Each is an ordinary market order
// with a type and a trigger price (checked on mainnet): take_sell / stop_sell close a long, take_buy / stop_buy a short.
// It carries the position's whole quantity, no margin (so it can only shrink the position), and as its price the worst
// price it may fill at once triggered, a little past the trigger. They rest, conditional, until the mark reaches the trigger.
import { MsgCancelDerivativeOrder, MsgCreateDerivativeMarketOrder, OrderTypeMap, type Msgs } from '@injectivelabs/sdk-ts'
import { BigNumber, big, chainMargin, chainPrice, chainQuantity, toTick, unrealizedPnl, ZERO } from './math'
import type { Position } from './positions'

export type TriggerKind = 'tp' | 'sl'

/** The fewest a trigger's worst price allows past it: a stop fills as a market order, often in a fast market. */
const MIN_SLIPPAGE_BPS = 100

/** What the position needs from these functions. */
type Held = Pick<Position, 'market' | 'subaccountId' | 'isLong' | 'quantity' | 'entry' | 'mark' | 'margin' | 'liquidation'>

/** take_sell / stop_sell for a long (they sell), take_buy / stop_buy for a short. */
function triggerType(isLong: boolean, kind: TriggerKind) {
	if (isLong) return kind === 'tp' ? OrderTypeMap.TAKE_SELL : OrderTypeMap.STOP_SELL
	return kind === 'tp' ? OrderTypeMap.TAKE_BUY : OrderTypeMap.STOP_BUY
}

/**
 * The worst price a trigger may fill at: the trigger moved by the slippage (at least 1 %) to the losing side, on the tick
 * and rounded further that way: down for a long's sell, up for a short's buy.
 */
export function triggerWorstPrice(p: Pick<Held, 'market' | 'isLong'>, trigger: BigNumber, slippageBps: number): BigNumber {
	const bps = Math.max(slippageBps, MIN_SLIPPAGE_BPS)
	const factor = big(10_000 + (p.isLong ? -bps : bps)).div(10_000)
	const price = toTick(trigger.times(factor), p.market.priceTick, p.isLong ? 'down' : 'up')
	return price.gt(0) ? price : p.market.priceTick
}

export type TriggerCheck =
	| { error: string }
	/** What the position would make (positive) or lose at that price, in quote, and as a fraction of its margin. */
	| { pnl: BigNumber; ofMargin: number | undefined }

/**
 * Whether a trigger price makes sense for the position: a take profit above the mark for a long (below for a short), a
 * stop loss the other way and before the liquidation price. Otherwise a few words that say why not.
 */
export function checkTrigger(p: Held, kind: TriggerKind, price: BigNumber): TriggerCheck {
	if (!price.gt(0)) return { error: 'Enter a price' }
	const above = price.gt(p.mark)
	const below = price.lt(p.mark)
	if (kind === 'tp') {
		if (p.isLong && !above) return { error: 'Must be above the mark price' }
		if (!p.isLong && !below) return { error: 'Must be below the mark price' }
	} else {
		if (p.isLong && !below) return { error: 'Must be below the mark price' }
		if (!p.isLong && !above) return { error: 'Must be above the mark price' }
		// The indexer gives a long with more margin than notional a liquidation price of 0 or less: it can't be liquidated.
		const liq = p.liquidation
		if (liq.gt(0) && (p.isLong ? price.lte(liq) : price.gte(liq))) return { error: 'Past the liquidation price' }
	}
	const pnl = unrealizedPnl(p.isLong, p.entry, price, p.quantity)
	return { pnl, ofMargin: p.margin.gt(0) ? pnl.div(p.margin).toNumber() : undefined }
}

/**
 * The trigger order: MsgCreateDerivativeMarketOrder (v1 params, like orderMsg) from the position's own subaccount, for
 * all of it, margin 0, at the worst price, with the trigger price in chain units. Fees go to the trader's own address.
 */
export function triggerMsg(p: Held, kind: TriggerKind, trigger: BigNumber, slippageBps: number, address: string): Msgs {
	const m = p.market
	const onTick = toTick(trigger, m.priceTick, 'down')
	return MsgCreateDerivativeMarketOrder.fromJSON({
		marketId: m.id,
		subaccountId: p.subaccountId,
		injectiveAddress: address,
		feeRecipient: address,
		orderType: triggerType(p.isLong, kind),
		price: chainPrice(m, triggerWorstPrice(p, onTick, slippageBps)),
		triggerPrice: chainPrice(m, onTick),
		quantity: chainQuantity(m, p.quantity),
		margin: chainMargin(m, ZERO),
	})
}

/** A resting trigger order, to cancel: its hash, from the subaccount it rests in. */
export type TriggerRef = { hash: string; marketId: string; subaccountId: string }

export const cancelTriggerMsg = (t: TriggerRef, address: string): Msgs =>
	MsgCancelDerivativeOrder.fromJSON({ marketId: t.marketId, subaccountId: t.subaccountId, injectiveAddress: address, orderHash: t.hash })

/**
 * One transaction's messages for the TP / SL dialog: the cancels of the orders the new ones replace first, then the new
 * ones (a price left out sends nothing for that kind).
 */
export function triggerMsgs(p: Held, set: Partial<Record<TriggerKind, BigNumber>>, replace: TriggerRef[], slippageBps: number, address: string): Msgs[] {
	const msgs: Msgs[] = replace.map((t) => cancelTriggerMsg(t, address))
	for (const kind of ['tp', 'sl'] as const) {
		const price = set[kind]
		if (price) msgs.push(triggerMsg(p, kind, price, slippageBps, address))
	}
	return msgs
}

/** The price at which the position makes `ofMargin` of its margin (0.25: +25 %; −0.1: a loss of 10 %): the quick picks. */
export function priceForReturn(p: Pick<Held, 'isLong' | 'entry' | 'quantity' | 'margin' | 'market'>, ofMargin: number): BigNumber | undefined {
	if (!p.quantity.gt(0)) return undefined
	// pnl = (price − entry) × q for a long: price = entry + pnl / q (a short: entry − pnl / q).
	const move = p.margin.times(ofMargin).div(p.quantity)
	const price = p.isLong ? p.entry.plus(move) : p.entry.minus(move)
	// On the tick, up for a long and down for a short: a profit at least the one asked, a loss at most.
	const onTick = toTick(price, p.market.priceTick, p.isLong ? 'up' : 'down')
	return onTick.gt(0) ? onTick : undefined
}
