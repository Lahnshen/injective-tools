// The account's perp positions (indexer), and the message that adds margin to one. (Closing is an order: perps/route.ts.)
import { MsgIncreasePositionMargin, type Msgs } from '@injectivelabs/sdk-ts'
import { indexerDerivatives } from '$lib/injective/clients'
import { BigNumber, chainMargin, humanPrice, humanQuantity, humanQuote, unrealizedPnl } from './math'
import type { Market } from './markets'
import { defaultSubaccount, type TriggerOrder } from './orders'

export type Position = {
	market: Market
	subaccountId: string
	isLong: boolean
	quantity: BigNumber
	entry: BigNumber
	mark: BigNumber
	/** Quote. */
	margin: BigNumber
	liquidation: BigNumber
	/** Unrealized PnL in quote, at the mark price. */
	pnl: BigNumber
	/** Entry notional / margin, e.g. 3 for "3x". */
	leverage: number
}

/** Open positions of every subaccount of the account. Positions on unknown markets are left out. */
export async function fetchPositions(address: string, markets: Map<string, Market>): Promise<Position[]> {
	const { positions } = await indexerDerivatives.fetchPositionsV2({ address, pagination: { limit: 100 } })
	const out: Position[] = []
	for (const p of positions) {
		const m = markets.get(p.marketId)
		if (!m) continue
		const quantity = humanQuantity(m, p.quantity)
		if (!quantity.gt(0)) continue
		const isLong = p.direction === 'long' || p.direction === 'buy'
		const entry = humanPrice(m, p.entryPrice)
		const mark = humanPrice(m, p.markPrice)
		const margin = humanQuote(m, p.margin)
		out.push({
			market: m,
			subaccountId: p.subaccountId,
			isLong,
			quantity,
			entry,
			mark,
			margin,
			liquidation: humanPrice(m, p.liquidationPrice),
			pnl: unrealizedPnl(isLong, entry, mark, quantity),
			leverage: margin.gt(0) ? entry.times(quantity).div(margin).toNumber() : 0,
		})
	}
	return out
}

/** The take profit or stop loss resting on a position (the newest). One left from a position the other way isn't its own. */
export const triggerOf = (p: Pick<Position, 'market' | 'subaccountId' | 'isLong'>, triggers: TriggerOrder[], kind: TriggerOrder['kind']): TriggerOrder | undefined =>
	triggers.find((t) => t.kind === kind && t.market.id === p.market.id && t.subaccountId === p.subaccountId && t.side === (p.isLong ? 'sell' : 'buy'))

/** "12x", "2.5x", "0.05x". */
export const leverageLabel = (leverage: number) => (leverage > 0 && leverage < 0.01 ? '<0.01x' : `${Number(leverage.toFixed(leverage >= 10 ? 0 : leverage >= 1 ? 1 : 2))}x`)

/** MsgIncreasePositionMargin: moves `amount` (quote, human) from the default subaccount into the position. */
export function addMarginMsg(p: Position, address: string, amount: BigNumber): Msgs {
	return MsgIncreasePositionMargin.fromJSON({
		marketId: p.market.id,
		injectiveAddress: address,
		srcSubaccountId: defaultSubaccount(address),
		dstSubaccountId: p.subaccountId,
		amount: chainMargin(p.market, amount),
	})
}
