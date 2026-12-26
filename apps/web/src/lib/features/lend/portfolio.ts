import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { resolveTokens, usdValue } from '$lib/tokens/tokens.svelte'
import { isDust, loadAccount, type LendPosition } from './lending'

const HREF = '/lend'

// Hydro Lending: deposits count toward net worth, loans against it. Amounts are valued at the app's prices, like every
// other section (the contract's own USD only for a token the app has no price for); the health factor is the contract's.
export const provider: PortfolioProvider = async (address) => {
	const account = await loadAccount(address)
	const deposits = account.deposits.filter((p) => !isDust(p))
	if (!deposits.length && !account.debts.length) return null
	// resolveTokens waits for the token list, so the app's prices are in below.
	const tokens = await resolveTokens([...deposits, ...account.debts].map((p) => p.denom))
	const symbolOf = (denom: string) => tokens.find((t) => t.denom === denom)?.symbol ?? denom
	const usdOf = (p: LendPosition) => usdValue(p.denom, p.amount) ?? p.usd
	const health = account.health === null ? undefined : `Health ${account.health > 100 ? '>100' : account.health.toFixed(2)}`

	const holdings: Holding[] = [
		...deposits.map((p): Holding => ({ id: `deposit-${p.denom}`, label: symbolOf(p.denom), sublabel: 'Supplied on Hydro', denom: p.denom, amount: p.amount, usd: usdOf(p), href: HREF })),
		...account.debts.map(
			(p): Holding => ({ id: `debt-${p.denom}`, label: symbolOf(p.denom), sublabel: 'Borrowed on Hydro', denom: p.denom, amount: p.amount, usd: -usdOf(p), href: HREF, detail: health, tone: 'short' }),
		),
	]
	return { key: 'lending', title: 'Hydro Lending', usd: worth(holdings), holdings, href: HREF }
}
