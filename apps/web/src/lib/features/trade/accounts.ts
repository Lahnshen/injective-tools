// The portfolio's "Trading accounts": money lying free on Injective's exchange, apart from the wallet. An account can have
// several subaccounts there ("Trading account 1, 2…" on Helix, or a bot's own); only the first, number 0, trades straight
// from the wallet. What the others hold is in no bank balance, and no order or position holds it either.
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { loadTokens, tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'

type IndexerPortfolio = { message?: string; portfolio?: { subaccounts?: { subaccountId: string; denom: string; deposit: { availableBalance: string } }[] } }

/** One token in one trading account, in base units. */
type Free = { subaccountId: string; denom: string; amount: bigint }

/** A subaccount's number: its last 12 bytes. The first one's is 0. */
export const accountNumber = (subaccountId: string) => BigInt(`0x${subaccountId.slice(-24)}`)

/** What lies free in each trading account. The first one is left out: the exchange leaves only fractions of a base unit in it. */
export function freeFunds(body: IndexerPortfolio): Free[] {
	return (body.portfolio?.subaccounts ?? []).flatMap(({ subaccountId, denom, deposit }) => {
		// A decimal string ("1135768.1"), whole base units first.
		const amount = BigInt(/^\d+/.exec(deposit.availableBalance)?.[0] ?? '0')
		return amount > 0n && accountNumber(subaccountId) > 0n ? [{ subaccountId, denom, amount }] : []
	})
}

/** The sums by token, most valuable first. Dust, and tokens nobody vouches for, aren't worth a row. */
export function accountRows(free: Free[]): Holding[] {
	const byDenom = new Map<string, Free[]>()
	for (const f of free) byDenom.set(f.denom, [...(byDenom.get(f.denom) ?? []), f])
	return [...byDenom]
		.flatMap(([denom, parts]): Holding[] => {
			const token = tokenOf(denom)
			const amount = parts.reduce((sum, p) => sum + p.amount, 0n)
			const usd = token.verified ? usdValue(denom, amount) : undefined
			if (usd === undefined ? !token.verified : usd < 0.01) return []
			const numbers = parts.map((p) => accountNumber(p.subaccountId)).sort((a, b) => (a < b ? -1 : 1))
			return [
				{
					id: `free-${denom}`,
					label: token.symbol,
					sublabel: `Trading account ${numbers.join(', ')}`,
					denom,
					amount: amount.toString(),
					usd,
					heldIn: parts.map((p) => ({ subaccountId: p.subaccountId, amount: p.amount.toString() })),
				},
			]
		})
		.sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))
}

export const accounts: PortfolioProvider = async (address) => {
	const res = await fetch(`${ENDPOINTS.indexer}/api/exchange/portfolio/v2/portfolio/${address}`, { signal: deadline(10_000) })
	const body = (await res.json().catch(() => undefined)) as IndexerPortfolio | undefined
	// Its answer (a 500) for an account that never traded.
	if (body?.message === 'account address not found') return null
	if (!res.ok || !body) throw new Error(`Trading balances failed (${res.status}).`)
	const free = freeFunds(body)
	if (free.length && !tokens.loaded) await loadTokens()
	const holdings = accountRows(free)
	return holdings.length ? { key: 'accounts', title: 'Trading accounts', usd: worth(holdings), holdings } : null
}
