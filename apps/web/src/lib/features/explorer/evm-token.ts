// EVM tokens as Blockscout names them, matched with the app's token registry.
import { short } from '$lib/format'
import { tokens } from '$lib/tokens/tokens.svelte'
import type { Token } from '$lib/tokens/types'
import type { BsToken } from './evm'

export type BsTokenLike = BsToken & { icon_url?: string | null }

/** The registry's token behind an ERC-20 address (its own erc20: denom, or a bank denom's MultiVM pair), by address. */
let index: { list: Token[]; byAddress: Map<string, Token> } | undefined
export function registryToken(address: string): Token | undefined {
	const list = tokens.list
	if (index?.list !== list) {
		const byAddress = new Map<string, Token>()
		for (const t of list) {
			if (!t.erc20) continue
			const key = t.erc20.toLowerCase()
			const known = byAddress.get(key)
			// A priced entry wins: prices are kept by denom.
			if (!known || (tokens.prices[known.denom] === undefined && tokens.prices[t.denom] !== undefined)) byAddress.set(key, t)
		}
		index = { list, byAddress }
	}
	return index.byAddress.get(address.toLowerCase())
}

/** A token's symbol: the registry's for a listed one, like everywhere in the app; else its contract's, name or address. */
export function symbolOf(t: BsToken): string {
	const known = registryToken(t.address_hash)
	return (known?.verified && known.symbol) || t.symbol || t.name || short(t.address_hash)
}

/** A Blockscout token as a Token: the registry's (with its logo), else one built from Blockscout's symbol and icon. */
export function tokenView(t: BsTokenLike): Token {
	const known = registryToken(t.address_hash)
	if (known) return t.icon_url && !known.logo ? { ...known, logo: t.icon_url } : known
	return {
		denom: `erc20:${t.address_hash}`,
		symbol: t.symbol || t.name || '?',
		name: t.name || t.address_hash,
		decimals: Number(t.decimals ?? 0),
		logo: t.icon_url ?? undefined,
		kind: 'evm',
		verified: false,
		sources: [],
	}
}
