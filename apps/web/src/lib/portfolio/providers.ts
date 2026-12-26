// Every feature's portfolio section, in display order. Wallet tokens are not here: the portfolio page reads them
// from the balances store directly.
import { provider as staking } from '$lib/features/stake/portfolio'
import { provider as liquid } from '$lib/features/liquid/portfolio'
import { provider as lending } from '$lib/features/lend/portfolio'
import { provider as memes } from '$lib/features/memes/portfolio'
import { provider as nfts } from '$lib/features/nfts/portfolio'
import { provider as buyback } from '$lib/features/buyback/portfolio'
import { accounts } from '$lib/features/trade/accounts'
import type { PortfolioProvider } from './types'

export const PROVIDERS: { key: string; load: PortfolioProvider }[] = [
	{ key: 'staking', load: staking },
	{ key: 'liquid-staking', load: liquid },
	// Loaded on use: they bring sdk-ts, which would triple what the first page loads.
	{ key: 'trading', load: async (address) => (await import('$lib/features/trade/portfolio')).perps(address) },
	{ key: 'orders', load: async (address) => (await import('$lib/features/trade/portfolio')).limitOrders(address) },
	{ key: 'accounts', load: accounts },
	{ key: 'lending', load: lending },
	{ key: 'memes', load: memes },
	{ key: 'nfts', load: nfts },
	{ key: 'buyback', load: buyback },
]
