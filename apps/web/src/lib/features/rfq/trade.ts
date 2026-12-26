// One RFQ trade from request to fill: ask for quotes, keep the usable ones, accept them at once through the session.
import { acceptQuoteMsg, fillFromResults, usableQuotes, type Fill, type RfqOrder, type UnfilledAction } from './quote'
import { prepareSettlement, settle, settlementFee, type Session } from './session'
import type { QuoteStream } from './taker.svelte'

export type Progress =
	| { step: 'requesting' }
	| { step: 'quotes'; count: number; best: string }
	| { step: 'settling'; count: number; best: string }

export type TradeResult =
	| { kind: 'filled'; fill: Fill; txHash: string; requested: string }
	| { kind: 'no-quotes'; received: number }

/**
 * Requests quotes for the order, drops expired or mismatched ones, sorts them best first and accepts them immediately
 * with the session key. Nothing is sent on chain when no quote is usable. `unfilledAction` says what the contract does
 * with the part the quotes don't fill (default: nothing). Throws SettleError when the tx fails.
 */
export async function runTrade(args: {
	stream: QuoteStream
	session: Session
	user: string
	order: RfqOrder
	/** The session's fee allowance left (INJ base units): it pays the gas, which grows with each quote accepted. */
	gasLeft: bigint
	unfilledAction?: UnfilledAction
	onProgress: (p: Progress) => void
}): Promise<TradeResult> {
	const { stream, session, user, order, gasLeft, unfilledAction = null, onProgress } = args
	onProgress({ step: 'requesting' })
	// Account number, sequence and block height are fetched while the makers answer.
	const prepared = prepareSettlement(session)
	prepared.catch(() => {}) // awaited below; this only keeps an early failure from being reported as unhandled

	const { rfqId, quotes } = await stream.request(order, {
		onQuote: (all) => {
			const usable = usableQuotes(all, { rfqId: all[0]!.rfqId, order, taker: user, now: Date.now() })
			if (usable[0]) onProgress({ step: 'quotes', count: usable.length, best: usable[0].price })
		},
	})
	const stillUsable = () => usableQuotes(quotes, { rfqId, order, taker: user, now: Date.now() })
	if (!stillUsable().length) return { kind: 'no-quotes', received: quotes.length }
	const settlement = await prepared
	// Quotes live 2–3 s: checked again now that nothing is left to wait for.
	const all = stillUsable()
	if (!all.length) return { kind: 'no-quotes', received: quotes.length }
	// Keep only as many quotes (best first) as the allowance can pay gas for; one always goes, and a too-small allowance
	// then fails with a readable "renew" error.
	let affordable = all.length
	while (affordable > 1 && settlementFee(affordable) > gasLeft) affordable--
	const usable = all.slice(0, affordable)

	onProgress({ step: 'settling', count: usable.length, best: usable[0]!.price })
	const msg = acceptQuoteMsg(order, rfqId, usable, `hub-${crypto.randomUUID()}`, unfilledAction)
	const settled = await settle(session, user, msg, usable.length, settlement)
	const fill = fillFromResults(settled.results, usable)
	return { kind: 'filled', fill, txHash: settled.txHash, requested: order.quantity }
}
