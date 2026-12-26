// The Community BuyBack section of the portfolio: INJ committed to the current round (until its auction ends) and
// rewards waiting to be claimed, one line per token. Both are held by the contract, not the wallet, so nothing here is
// also a wallet balance.
import { fmtUsd } from '$lib/format'
import { INJ_DENOM } from '$lib/injective/config'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { loadTokens, resolveTokens, tokens as tokenList, usdValue } from '$lib/tokens/tokens.svelte'
import { fetchAccount, fetchRound } from './api'
import { basketShareUsd } from './math'

const HREF = '/buyback'

export const provider: PortfolioProvider = async (address) => {
	// The portfolio starts sections before the token list is in; the values below need its prices.
	const [account] = await Promise.all([fetchAccount(address), tokenList.loaded ? undefined : loadTokens().catch(() => {})])
	// Without its past rounds the section can't tell whether rewards are waiting: a failure, not "nothing to claim".
	if (account.historyError) throw new Error(account.historyError)
	const holdings: Holding[] = []

	// Once the auction ends the commit is burned and its reward shows as claimable instead. Its value is the INJ put in;
	// the second line has what the /buyback page shows for it, its share of the basket (without it if the round can't load).
	if (account.joined && account.roundPhase !== 'settled') {
		const round = await fetchRound().catch(() => undefined)
		const share = round?.contractRoundId === account.contractRoundId ? basketShareUsd(round, BigInt(account.deposit)) : undefined
		holdings.push({
			id: 'committed',
			label: 'INJ',
			sublabel: `Committed, round ${account.contractRoundId}${share !== undefined ? ` · ≈ ${fmtUsd(share)} of the basket` : ''}`,
			denom: INJ_DENOM,
			amount: account.deposit,
			usd: usdValue(INJ_DENOM, account.deposit),
			href: HREF,
		})
	}

	// Unclaimed rewards summed per token over every claimable round.
	const unclaimed = new Map<string, { amount: bigint; usd?: number }>()
	for (const round of account.history.filter((r) => r.claimable)) {
		for (const coin of round.earned) {
			const sum = unclaimed.get(coin.denom) ?? { amount: 0n }
			sum.amount += BigInt(coin.amount)
			if (coin.usd !== undefined) sum.usd = (sum.usd ?? 0) + coin.usd
			unclaimed.set(coin.denom, sum)
		}
	}
	const tokens = await resolveTokens([...unclaimed.keys()])
	const rewards = tokens
		.map((token): Holding => {
			const { amount, usd } = unclaimed.get(token.denom)!
			return {
				id: `reward:${token.denom}`,
				label: token.symbol,
				sublabel: 'Unclaimed BuyBack reward',
				denom: token.denom,
				amount: amount.toString(),
				usd: usd ?? usdValue(token.denom, amount),
				href: HREF,
			}
		})
		.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
	holdings.push(...rewards)

	if (!holdings.length) return null
	return {
		key: 'buyback',
		title: 'Community BuyBack',
		usd: worth(holdings),
		holdings,
		href: HREF,
	}
}
