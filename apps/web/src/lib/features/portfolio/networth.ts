// Net worth: wallet tokens plus every feature section, each dollar counted once.
import type { PortfolioSection } from '$lib/portfolio/types'
import { toHuman } from '$lib/format'
import { tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
import type { Balance, Token } from '$lib/tokens/types'
import type { SectionSlot } from './sections.svelte'

export type WalletRow = {
	token: Token
	raw: bigint
	/** Human amount, for sorting only. */
	amount: number
	price?: number
	usd?: number
	/** Title of the section that already counts this balance (e.g. hINJ in Liquid staking), so net worth skips it here. */
	countedIn?: string
}

/** The wallet balances that sections already count (liquid staking tokens, meme coins), as denom → section title. */
function claimedBalances(sections: PortfolioSection[]): Map<string, string> {
	const claimed = new Map<string, string>()
	for (const s of sections) for (const h of s.holdings) if (h.denom && h.inWallet) claimed.set(h.denom, s.title)
	return claimed
}

/**
 * The wallet's non-zero balances as rows, sorted by value, then amount. Only verified tokens get a price and a value:
 * scam airdrops come with absurd prices (an unverified "RealTrumPepe" at $540 made one account worth $2.7M). A balance
 * that a section lists too is marked `countedIn` that section.
 */
export function walletRows(list: Balance[], sections: PortfolioSection[]): WalletRow[] {
	const claimed = claimedBalances(sections)
	return list
		.filter((b) => b.amount !== '0')
		.map((b) => {
			const token = tokenOf(b.denom)
			const raw = BigInt(b.amount)
			return {
				token,
				raw,
				amount: Number(toHuman(raw, token.decimals)),
				price: token.verified ? tokens.prices[b.denom] : undefined,
				usd: token.verified ? usdValue(b.denom, raw) : undefined,
				countedIn: claimed.get(b.denom),
			}
		})
		.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || b.amount - a.amount)
}

/** The wallet's part of net worth: priced balances that no section counts. */
export const walletUsd = (rows: WalletRow[]) => rows.reduce((sum, r) => sum + (r.countedIn ? 0 : (r.usd ?? 0)), 0)

/** Titles of the sections that failed and would have counted toward net worth (NFTs never do). */
export const notCounted = (slots: SectionSlot[]) => slots.filter((s) => s.status === 'error' && s.key !== 'nfts').map((s) => s.title)
