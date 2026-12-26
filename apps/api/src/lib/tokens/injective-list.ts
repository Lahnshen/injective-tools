// The official InjectiveLabs token list (github.com/InjectiveLabs/injective-lists, json/tokens/mainnet.json).
import type { Token } from '../../types'
import { getJson } from '../http'
import { isContractAddress } from '../address'
import { cw20Of, denomFields } from './denoms'

const INJECTIVE_LIST_URL = 'https://raw.githubusercontent.com/InjectiveLabs/injective-lists/master/json/tokens/mainnet.json'

/** One entry of the list (the fields we use). */
type ListEntry = {
	denom: string
	/** The CW20 contract for tokenType 'cw20'; the Ethereum address for peggy tokens (not Injective EVM). */
	address?: string
	symbol: string
	name?: string
	decimals: number
	logo?: string
	externalLogo?: string
	/** native | erc20 (peggy and erc20: denoms) | evm | ibc | tokenFactory | cw20 | lp | insuranceFund | symbol */
	tokenType: string
	tokenVerification: 'verified' | 'unverified' | string
}

// The list's stand-in image for tokens without a logo; the UI draws its own fallback instead.
const NO_LOGO = '63a231c0-d1c3-4901-1e28-7c4410dfaa00'
const realLogo = (url?: string) => (url && !url.includes(NO_LOGO) ? url : undefined)

/**
 * The list as Tokens. CW20 contracts listed by address become 'cw20:<addr>'; each CW20-adapter denom also yields the
 * plain 'cw20:<addr>' form (same metadata) so CW20 balances of it are found. Entries of tokenType 'symbol' are skipped:
 * they name derivative-market tickers (AAPL, XAU…), not bank denoms; so are placeholders named 'Unknown'.
 */
export async function injectiveListTokens(): Promise<Token[]> {
	const entries = await getJson<ListEntry[]>(INJECTIVE_LIST_URL, {}, 60_000)
	const out = new Map<string, Token>()
	const adapterForms: Token[] = []
	for (const e of entries) {
		// Hundreds of entries are placeholders ('Unknown', often 0 decimals): the chain's own metadata says more.
		if (e.tokenType === 'symbol' || !e.denom || !Number.isInteger(e.decimals) || /^unknown$/i.test(e.symbol)) continue
		const denom = e.tokenType === 'cw20' && isContractAddress(e.denom) ? `cw20:${e.denom}` : e.denom
		const token: Token = {
			...denomFields(denom),
			symbol: e.symbol,
			name: e.name || e.symbol,
			decimals: e.decimals,
			verified: e.tokenVerification === 'verified',
			sources: ['injective-lists'],
		}
		const logo = realLogo(e.logo) ?? realLogo(e.externalLogo)
		if (logo) token.logo = logo
		if (!out.has(denom)) out.set(denom, token)
		const cw20 = cw20Of(denom)
		if (cw20 && !denom.startsWith('cw20:')) adapterForms.push({ ...token, ...denomFields(`cw20:${cw20}`) })
	}
	// An explicit 'cw20:' entry wins over the one derived from its adapter denom.
	for (const t of adapterForms) if (!out.has(t.denom)) out.set(t.denom, t)
	return [...out.values()]
}
