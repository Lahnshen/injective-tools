// What each feature contributes to the portfolio page (the home page). A feature exports a `provider` from
// $lib/features/<feature>/portfolio.ts; $lib/portfolio/providers.ts lists them all.

import type { OwnedNft } from '$lib/features/nfts/types'
import type { Token } from '$lib/tokens/types'

export type Holding = {
	/** Unique within its section. */
	id: string
	/** Main line, e.g. "INJ", "Bad Kids #1234", "BTC/USDC". */
	label: string
	/** After it: a position's side and leverage, or that stake earns nothing where it is. */
	badge?: { text: string; tone: 'long' | 'short' | 'warning' }
	/** Second line, e.g. "Staked with Binance Staking", "Supplied on Hydro". */
	sublabel?: string
	/** Token denom (for the icon and formatting), when the holding is an amount of a token. */
	denom?: string
	/** Amount in base units of `denom`. */
	amount?: string
	/** Value in USD, when known. */
	usd?: number
	/** The whole wallet balance of `denom`: net worth counts it here instead of under Wallet. */
	inWallet?: boolean
	/** Image URL (an NFT's, a meme coin's), shown instead of the denom's logo; '' for no picture. */
	image?: string
	/** The token whose logo it has when that isn't `denom`'s: what a market trades, not what its margin is in. */
	token?: Token
	/** Where to manage it in the app, e.g. '/stake'. */
	href?: string
	/** One fact about it, e.g. "PnL +$12.40", "2 orders". */
	detail?: string
	/** Tone of `detail`. */
	tone?: 'long' | 'short' | 'warning'
	/** A page about it on another site (e.g. the NFT on Talis): a row action that opens in a new tab. */
	external?: { label: string; href: string }
	/** An NFT: the connected account's rows get Transfer. */
	nft?: OwnedNft
	/** Money in trading accounts: how much of it each one holds, in base units (what Withdraw takes out). */
	heldIn?: { subaccountId: string; amount: string }[]
}

export type PortfolioSection = {
	/** 'trading' is perps, 'orders' spot limit orders, 'accounts' the money in trading accounts. */
	key: 'staking' | 'liquid-staking' | 'trading' | 'orders' | 'accounts' | 'lending' | 'nfts' | 'memes' | 'buyback'
	title: string
	/** What it adds to net worth: worth(holdings). None for NFTs. */
	usd?: number
	holdings: Holding[]
	/** Link to the feature page; none when the app has no page for it (NFTs, trading accounts). */
	href?: string
}

/** What the holdings with a price are worth together (debts negative); undefined when none has one. */
export function worth(holdings: Holding[]): number | undefined {
	const priced = holdings.flatMap((h) => (h.usd === undefined ? [] : [h.usd]))
	return priced.length ? priced.reduce((sum, usd) => sum + usd, 0) : undefined
}

/** Loads a feature's section for an inj1… address; null when the account has nothing there. Throws on failure. */
export type PortfolioProvider = (injectiveAddress: string) => Promise<PortfolioSection | null>
