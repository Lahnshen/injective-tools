// What every swap venue answers with, so the page can compare them and execute the chosen one the same way.
import type { TxResult } from '$lib/injective/tx'
import type { Token } from '$lib/tokens/types'
import type { Hex } from '$lib/wallet/wallet.svelte'

export type VenueId = 'choice' | 'helix' | 'spot' | 'clmm' | 'curve' | 'wrap'

/** The connected account, as the venues need it. */
export type Account = { injective: string; evm: Hex; canEvm: boolean }

export type SwapRequest = {
	from: Token
	to: Token
	/** Base units of `from`. */
	amountIn: bigint
	slippageBps: number
	/** Absent before a wallet connects: venues still quote, but may not build a transaction. */
	account?: Account
}

/** One hop of a route, for display. Tokens in whatever form the venue names them (denom, 0x, inj1…). */
export type Hop = { venue: string; tokenIn: string; tokenOut: string }
/** A path the input takes, with its share of the input in basis points. */
export type RoutePath = { shareBps: number; hops: Hop[] }

/**
 * Transactions to send before the swap (ERC-20 allowances), with the token they approve and how many there are.
 * `run` reads the allowances again and sends only what is still missing, one after another; `onStep(i, of)` is called
 * before each one.
 */
export type Approval = { symbol: string; count: number; run: (onStep?: (step: number, of: number) => void) => Promise<TxResult> }

export type Quote = {
	venue: VenueId
	/** The venue, e.g. "Choice", "Helix order book", "Helix spot market", "sprout.fun curve", "Wrap" (its hops are in `paths`). */
	name: string
	request: SwapRequest
	/** Base units of `from` the route spends. */
	amountIn: bigint
	/** Base units of `to` it pays at the quote. */
	amountOut: bigint
	/** The slippage floor the transaction carries (equal to amountOut for a wrap). */
	minOut: bigint
	/** false for a wrap: 1:1, no slippage. */
	slippage: boolean
	/** Only an EVM wallet (MetaMask, Rabby…, or the dev key) can sign it. */
	needsEvm: boolean
	/** Whether it carries a transaction to sign (a quote asked before a wallet connected may not). */
	signable: boolean
	/** A fee the venue reports, in base units of `denom`. */
	fee?: { amount: bigint; denom: string }
	/**
	 * A market order on one Helix spot market (venue 'spot'): the worst price it may fill at, human, as
	 * "1 BASE = x QUOTE". It fills only what the book has within that price (IOC), so the page shows this instead of a
	 * minimum received.
	 */
	worstPrice?: string
	paths?: RoutePath[]
	/** Date.now() when the quote came back. */
	at: number
	/** The allowance transactions still needed before execute() can succeed, or null. Reads the chain. */
	approval?: () => Promise<Approval | null>
	/** Signs and sends the swap (after approval() is null). */
	execute: () => Promise<TxResult>
}
