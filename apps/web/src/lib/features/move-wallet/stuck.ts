// What a move can't take: staked and unbonding INJ, rewards, Hydro loans, perps, orders, money in trading accounts, BuyBack tickets,
// liquid staking that's still unbonding, and the locked part of a vesting account. Read from the portfolio's own
// sections, so each says the same as there; each row says why it stays and links to where it's dealt with.
import type { Holding, PortfolioProvider } from '$lib/portfolio/types'
import { lcd } from '$lib/injective/rpc'

type Stuck = { key: string; label: string; sub?: string; denom?: string; amount?: string; usd?: number; why: string; href: string }

type Part = { key: string; load: PortfolioProvider; why: (h: Holding) => string; href: string }

const PARTS: Part[] = [
	{
		key: 'staking',
		load: async (a) => (await import('$lib/features/stake/portfolio')).provider(a),
		why: (h) => (h.id === 'rewards' ? 'Claim them first, or leave them' : h.id === 'unbonding' ? 'Arrives in this wallet; move it after' : 'Unstake first (21 days), or leave it'),
		href: '/stake',
	},
	{ key: 'liquid-staking', load: async (a) => (await import('$lib/features/liquid/portfolio')).provider(a), why: () => 'Finish it first, or leave it', href: '/stake' },
	{ key: 'lending', load: async (a) => (await import('$lib/features/lend/portfolio')).provider(a), why: (h) => (h.usd !== undefined && h.usd < 0 ? 'Repay first' : 'Withdraw first, or leave it'), href: '/lend' },
	{ key: 'trading', load: async (a) => (await import('$lib/features/trade/portfolio')).perps(a), why: (h) => (h.badge ? 'Close it first; its margin stays' : 'Cancel first, or leave it'), href: '/perps' },
	{ key: 'orders', load: async (a) => (await import('$lib/features/trade/portfolio')).limitOrders(a), why: () => 'Cancel first, or leave it', href: '/swap?tab=limit' },
	{ key: 'accounts', load: async (a) => (await import('$lib/features/trade/accounts')).accounts(a), why: () => 'Withdraw it on Portfolio first, or leave it', href: '/' },
	{ key: 'buyback', load: async (a) => (await import('$lib/features/buyback/portfolio')).provider(a), why: () => 'Stays with this wallet', href: '/buyback' },
]

export type StuckResult = { rows: Stuck[]; failed: string[] }

const NAMES: Record<string, string> = { staking: 'staking', 'liquid-staking': 'liquid staking', lending: 'Hydro', trading: 'perps', orders: 'limit orders', accounts: 'trading accounts', buyback: 'BuyBack', vesting: 'vesting' }

/** Everything that stays, and the parts that couldn't be read (named, so the page can say so and try again). */
export async function loadStuck(address: string): Promise<StuckResult> {
	const results = await Promise.allSettled([
		...PARTS.map(async (part): Promise<Stuck[]> => {
			const section = await part.load(address)
			// Liquid staking tokens in the wallet are tokens like any other: they move with the rest.
			return (section?.holdings ?? [])
				.filter((h) => !h.inWallet)
				.map((h) => ({ key: `${part.key}:${h.id}`, label: h.badge ? `${h.label} ${h.badge.text}` : h.label, sub: h.sublabel, denom: h.denom, amount: h.amount, usd: h.usd, why: part.why(h), href: h.href ?? part.href }))
		}),
		vesting(address),
	])
	const keys = [...PARTS.map((p) => p.key), 'vesting']
	return {
		rows: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
		failed: results.flatMap((r, i) => (r.status === 'rejected' ? [NAMES[keys[i]!]!] : [])),
	}
}

/** A vesting account's locked coins can't be sent: they stay until they vest. */
async function vesting(address: string): Promise<Stuck[]> {
	type Account = { '@type'?: string; base_vesting_account?: { original_vesting?: { denom: string; amount: string }[]; end_time?: string } }
	const { account } = await lcd<{ account?: Account }>(`/cosmos/auth/v1beta1/accounts/${address}`).catch((err: unknown) => {
		// An account that has never sent anything has no entry: it vests nothing.
		if (err instanceof Error && /not found/i.test(err.message)) return { account: undefined }
		throw err
	})
	if (!account?.['@type']?.includes('Vesting')) return []
	const end = Number(account.base_vesting_account?.end_time ?? 0) * 1000
	if (end && end < Date.now()) return []
	return (account.base_vesting_account?.original_vesting ?? []).map((c) => ({ key: `vesting:${c.denom}`, label: 'Vesting', sub: 'Locked until it vests', denom: c.denom, amount: c.amount, why: 'Stays until it vests', href: '/' }))
}
