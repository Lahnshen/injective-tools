// The perps page's RFQ state: the connected account's TakerStream, its one-click trading session, and the one RFQ trade
// that may run at a time (from the order panel or a position's Close).
import type { TxResult } from '$lib/injective/tx'
import { refreshBalances } from '$lib/stores/balances.svelte'
import { SESSION_GAS_ALLOWANCE } from './config'
import type { RfqOrder, UnfilledAction } from './quote'
import { disableSession, enableSession, loadSession, sessionStatus, settlementFee, type Session } from './session'
import { QuoteStream } from './taker.svelte'
import { runTrade, type Progress, type TradeResult } from './trade'

export const desk = $state({
	user: undefined as string | undefined,
	session: undefined as Session | undefined,
	/** INJ base units the session may still spend on gas; undefined until the chain says. */
	gasLeft: undefined as bigint | undefined,
	/** The stored session is being checked on chain. */
	checking: false,
	/** A trade is running. */
	busy: false,
})

let stream = $state<QuoteStream | undefined>()

/** The TakerStream's connection state ('connected', 'connecting', 'reconnecting'…), '' without an account. */
export const streamState = () => stream?.state ?? ''

/** Opens the TakerStream for this account and loads its session; call with undefined to close (page left). */
export function attach(user: string | undefined) {
	if (user === desk.user) return
	stream?.destroy()
	stream = undefined
	Object.assign(desk, { user, session: undefined, gasLeft: undefined, checking: false, busy: false })
	if (!user) return
	stream = new QuoteStream(user)
	stream.connect().catch(() => {}) // the state shows it; a request connects again
	void checkSession(user)
}

/** The stored session, if its grant and fee allowance are still on chain. */
async function checkSession(user = desk.user) {
	// A trade of the previous account finishing after a switch must not touch the new account's session.
	if (!user || user !== desk.user) return
	const stored = loadSession(user)
	if (!stored) return void (desk.session = undefined)
	desk.checking = true
	try {
		const status = await sessionStatus(user, stored)
		if (desk.user !== user) return
		desk.session = status.active ? stored : undefined
		desk.gasLeft = status.gasLeft
	} catch {
		// The LCD didn't answer: the stored session is used, and a trade reports the chain's error if it no longer works.
		if (desk.user === user) desk.session = stored
	} finally {
		if (desk.user === user) desk.checking = false
	}
}

/** Whether the session's allowance can still pay for a one-quote trade, as far as we know. */
export const gasEnough = () => desk.gasLeft === undefined || desk.gasLeft >= settlementFee(1)

export async function enable(): Promise<TxResult> {
	const user = desk.user
	if (!user) throw new Error('Connect a wallet first.')
	// A session whose allowance ran out is replaced: its grant is revoked in the same tx.
	const previous = desk.session ?? loadSession(user)
	const { session, result } = await enableSession(user, previous)
	// The tx landed, so the grants and allowance exist. Not read back now: a load-balanced LCD node a block behind would
	// answer "no grants" and turn the new session off. The next check (after a trade, or on the next visit) reads them.
	if (desk.user === user) Object.assign(desk, { session, gasLeft: SESSION_GAS_ALLOWANCE })
	return result
}

export async function disable(): Promise<TxResult | undefined> {
	const { user, session } = desk
	if (!user || !session) return undefined
	const result = await disableSession(user, session)
	if (desk.user === user) desk.session = undefined
	return result
}

/**
 * Runs one RFQ trade through the session; balances and the gas left are read again after it. `unfilledAction` (a limit
 * order's rest on the orderbook) goes into accept_quote as is.
 */
export async function trade(order: RfqOrder, onProgress: (p: Progress) => void, unfilledAction: UnfilledAction = null): Promise<TradeResult> {
	const { user, session } = desk
	if (!user || !session || !stream) throw new Error('Enable one-click trading first.')
	if (desk.busy) throw new Error('Another trade is still running.')
	desk.busy = true
	try {
		return await runTrade({ stream, session, user, order, gasLeft: desk.gasLeft ?? SESSION_GAS_ALLOWANCE, unfilledAction, onProgress })
	} finally {
		// After an account switch, `busy` is the new account's (attach reset it): left alone.
		if (desk.user === user) desk.busy = false
		void refreshBalances()
		void checkSession(user)
	}
}
