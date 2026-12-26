// What a proposal does, in words anyone understands: the shapes the decoder (plain.ts) produces and what it needs to
// know from outside (Env). Everything read from the network goes through Env, so tests pass a fake one.
import type { Proposal } from '../types'

export type Topic = 'market' | 'fees' | 'money' | 'rewards' | 'upgrade' | 'contract' | 'access' | 'prices' | 'bridge' | 'staking' | 'setting' | 'token' | 'text'

/** One setting that changes. */
export type Change = {
	/** "Fee for listing a spot market". */
	what: string
	/** "20 INJ"; absent when it isn't known for certain. */
	from?: string
	/** "25 INJ". */
	to: string
	/** One short sentence: what this setting is for. */
	why?: string
	/** "TSLA/USDT" when several markets change. */
	group?: string
}

/** `account`: the address its label (a payment's recipient) or its value (after "Paid to") stands for; the page links it. */
export type Fact = { label: string; value: string; title?: string; account?: { of: 'label' | 'value'; address: string } }

export type Plain = {
	topic: Topic
	/** One sentence, at most ~110 characters, starting with a verb. */
	headline: string
	/** 1–4 short sentences: what it means for traders, stakers, holders. */
	meaning: string[]
	/** The settings that really change, most important first. */
	changes: Change[]
	/** What isn't a change: paid to, amount and its worth, planned time, contract… */
	facts: Fact[]
	/** When and how it takes effect if it passes ("Takes effect at once."); for a passed one, what happened. */
	ifPasses: string
	/** "Nothing changes: …"; for a rejected one, in the past. */
	ifFails: string
	/** Only when there's something to be careful about. */
	careful?: string
	/** The terms it couldn't avoid, one sentence each (at most 4). */
	words: { word: string; means: string }[]
	/** False when some part couldn't be put in words: the page points to the technical details. */
	complete: boolean
}

export type TokenInfo = { symbol: string; name?: string; decimals: number }

export type MarketKind = 'spot' | 'perp' | 'futures' | 'binary'

/** An exchange market as the indexer knows it (live or long gone). */
export type MarketRef = {
	ticker: string
	kind: MarketKind
	baseDenom?: string
	quoteDenom: string
	/** Spot: the base token's decimals; 0 for derivatives (whole units). */
	baseDecimals: number
	quoteDecimals: number
}

/**
 * A market's settings on chain now, in human units (exchange v2), keyed as in a v2 update message: 'initial_margin_ratio',
 * 'maker_fee_rate', 'min_price_tick_size', 'status', 'ticker', 'hourly_funding_rate_cap', 'oracle_base'…
 */
export type MarketNow = Record<string, string>

export type Env = {
	/** A token's symbol and decimals; undefined when nobody lists it. */
	token(denom: string): Promise<TokenInfo | undefined>
	/** A token's price in US dollars today. */
	price(denom: string): Promise<number | undefined>
	/** An exchange market by id. */
	market(id: string): Promise<MarketRef | undefined>
	/** A market's settings on chain now (for an open proposal's "from"). */
	marketNow(id: string): Promise<MarketNow | undefined>
	/** A module's settings on chain now, as the LCD gives them ('exchange', 'mint', 'staking'…). */
	params(module: string): Promise<Record<string, unknown> | undefined>
	/** The name an address is known by: a contract's label, a validator's moniker, a module; undefined for an account. */
	addressName(address: string): Promise<string | undefined>
	/** The chain an IBC light client follows, by name ('Osmosis'). */
	ibcChain(clientId: string): Promise<string | undefined>
	/** When a block was (or, ahead of the chain, about when it will be) made, in ms. */
	blockTime(height: number): Promise<{ at: number; estimated: boolean } | undefined>
	/** The ids of the passed proposals before `id` that carry a message of one of `types`, newest first. */
	passedBefore(id: number, types: string[]): Promise<number[]>
	/** One proposal in full. */
	proposal(id: number): Promise<Proposal | undefined>
	/** Now, in ms. */
	now(): number
	/** The explorer's label for a message type ('Launch spot market'), for a type nothing here knows. */
	label(type: string): string
}

export type { Proposal }
