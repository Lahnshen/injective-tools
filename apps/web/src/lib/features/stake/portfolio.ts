// The Staking section of the portfolio: one line per delegation, plus claimable rewards and INJ still unbonding.
import { fmtDay } from '$lib/dates'
import { short } from '$lib/format'
import { INJ_DENOM } from '$lib/injective/config'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { loadTokens, tokens, usdValue } from '$lib/tokens/tokens.svelte'
import { loadStakeAccount } from './account'
import { paysNothing } from './math'

export const provider: PortfolioProvider = async (address) => {
	const account = await loadStakeAccount(address)
	if (!tokens.loaded) await loadTokens() // INJ's price: the list loads alongside the account, not before it
	const line = (id: string, label: string, amount: bigint, sublabel?: string): Holding => ({
		id,
		label,
		sublabel,
		denom: INJ_DENOM,
		amount: amount.toString(),
		usd: usdValue(INJ_DENOM, amount),
		href: '/stake',
	})

	const holdings = account.delegations
		.filter((d) => d.amount > 0n)
		.map((d): Holding => {
			const v = account.validators[d.validator]
			return { ...line(d.validator, v?.moniker ?? short(d.validator, 14, 6), d.amount), badge: v && paysNothing(v) ? { text: 'Not earning', tone: 'warning' } : undefined }
		})
	if (account.totalRewards > 0n) holdings.push(line('rewards', 'Rewards', account.totalRewards))
	if (account.totalUnbonding > 0n) {
		const [next, ...later] = account.unbondings
		holdings.push(line('unbonding', 'Unstaking', account.totalUnbonding, `${later.length ? 'The next arrives' : 'Arrives'} ${fmtDay(next!.completesAt)}`))
	}
	if (!holdings.length) return null

	return {
		key: 'staking',
		title: 'Staking',
		usd: worth(holdings),
		holdings,
		href: '/stake',
	}
}
