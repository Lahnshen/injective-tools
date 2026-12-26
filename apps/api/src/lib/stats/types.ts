// Shapes served by /api/stats: the numbers behind the explorer's home page. All values are for display (plain numbers,
// USD unless said otherwise); the web app keeps a copy of these types.

/** What a transaction is busy with, by its first message (an authz exec by the first message it runs). */
export type LiveKind = 'perps' | 'spot' | 'evm' | 'contract' | 'transfer' | 'oracle' | 'bridge' | 'stake' | 'other'

export type LiveTx = {
	/** As the indexer gives it (0x…). */
	hash: string
	/** tx_number: the chain-wide running number of the transaction. */
	n: number
	height: number
	/** Block time, ms. */
	time: number
	kind: LiveKind
	/** What it does, a few words in sentence case, as the app's explorer says it: "Limit buy", "Send", "Relay Chainlink prices". */
	label: string
	/** The first signer (inj1…); for an EVM transaction, its sender as inj1…. */
	sender?: string
	/** How many other messages it carries (its messages − 1); left out when 0. */
	more?: number
	/** For a plain send of one coin: what is sent (base units). */
	coin?: { denom: string; amount: string }
	failed?: true
}

export type Live = {
	/** The last 40 transactions, or the last 40 of ?kind=, newest first. */
	txs: LiveTx[]
	/** Transactions a second over what is in memory from the last 60 s. */
	perSecond: number
	/** Transactions per kind, most first, over everything in memory. */
	mix: { kind: LiveKind; count: number }[]
	/** What the mix is over: how many transactions, spanning how many seconds. */
	seen: { txs: number; seconds: number }
	/** The newest tx_number: transactions since the chain began. */
	total: number
}

export type Network = {
	/** Whole UTC days ('YYYY-MM-DD'), oldest first, no gaps, ending yesterday: transactions and blocks in each. */
	days: { day: string; txs: number; blocks: number }[]
	/** The last 48 whole hours, oldest first (time: the hour's start, ms). */
	hours: { time: number; txs: number; blocks: number }[]
	/** Since 00:00 UTC. usual: the average of the last 7 days up to the same time of day (left out until known). */
	today: { txs: number; blocks: number; usual?: number }
	/** From the indexer's stats: all transactions, addresses and assets ever, and transactions in the last 30 days. */
	totals: { txs: number; addresses: number; assets: number; txs30d: number }
	/** When the answer was made, ms. */
	updatedAt: number
}

/** [time, value]: ms at 00:00 UTC, oldest first. */
export type Point = [time: number, value: number]

export type Economy = {
	inj: {
		/** USD now. */
		price: number
		/** Whole INJ. */
		supply: number
		/** Bonded INJ, whole. */
		staked: number
		/** price × supply. */
		marketCap: number
		/** staked / supply. */
		stakedShare: number
		/** Staking APR as /api/stake has it, a fraction. */
		apr?: number
		/** Daily USD price over the last year. */
		history: Point[]
	}
	/** Value locked in Injective's DeFi (DefiLlama); left out when it can't be read. */
	tvl?: { now: number; history: Point[] }
	/** Stablecoins on Injective (DefiLlama), all pegs added up; left out when they can't be read. */
	stablecoins?: { now: number; history: Point[] }
}

/** A market's last 24 h. */
export type TopMarket = {
	/** Market id (0x…). */
	id: string
	ticker: string
	/** Spot: the base token's denom. */
	denom?: string
	/** USD traded in the last 24 h. */
	volume: number
	/** Price change over 24 h, a fraction. */
	change?: number
	/** Last price, in the quote token. */
	price?: number
}

export type Volume = {
	/** USD traded in the last 24 h. */
	day: number
	/** How many markets traded in the last 24 h. */
	markets: number
	/** USD per whole UTC day, oldest first, up to 180 days; the day still running is left out. */
	history: Point[]
	/** The 10 markets with the most volume in the last 24 h. */
	top: TopMarket[]
}

export type Trading = {
	/** openInterest: USD, one side of every open position, at the markets' last prices. */
	perps: Volume & { openInterest?: number }
	spot: Volume
	/** When the 24 h figures were read, ms. */
	updatedAt: number
}
