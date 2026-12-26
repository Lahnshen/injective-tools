// What a denom says about its token: kind, CW20 behind an adapter denom, and a placeholder for unknown denoms.
import type { Token, TokenKind } from '../../types'
import { isContractAddress } from '../address'

/** InjectiveLabs' CW20 adapter: the bank denom factory/<adapter>/<cw20> is a CW20 moved into the bank module 1:1. */
export const CW20_ADAPTER = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'

export function kindOf(denom: string): TokenKind {
	if (denom === 'inj') return 'native'
	if (denom.startsWith('peggy0x')) return 'peggy'
	if (denom.startsWith('ibc/')) return 'ibc'
	if (denom.startsWith('factory/')) return 'factory'
	if (denom.startsWith('erc20:')) return 'evm'
	if (denom.startsWith('cw20:')) return 'cw20'
	return 'other'
}

/** The CW20 contract behind a denom: 'cw20:<addr>' or the adapter's factory/<adapter>/<addr>. */
export function cw20Of(denom: string): string | undefined {
	const addr = denom.startsWith('cw20:') ? denom.slice(5) : denom.startsWith(`factory/${CW20_ADAPTER}/`) ? denom.split('/')[2] : undefined
	return addr && isContractAddress(addr) ? addr : undefined
}

/** The ERC20 address of an 'erc20:0x…' bank denom (a token born on Injective EVM). */
export function erc20Of(denom: string): `0x${string}` | undefined {
	const addr = denom.startsWith('erc20:') ? denom.slice(6) : undefined
	return addr && /^0x[0-9a-fA-F]{40}$/.test(addr) ? (addr as `0x${string}`) : undefined
}

/** The fields every token of this denom has whatever the source: kind and the CW20/ERC20 forms the denom itself names. */
export function denomFields(denom: string): Pick<Token, 'denom' | 'kind' | 'cw20' | 'erc20'> {
	const fields: Pick<Token, 'denom' | 'kind' | 'cw20' | 'erc20'> = { denom, kind: kindOf(denom) }
	const cw20 = cw20Of(denom)
	if (cw20) fields.cw20 = cw20
	const erc20 = erc20Of(denom)
	if (erc20) fields.erc20 = erc20
	return fields
}

/**
 * A token we know nothing about: symbol from the denom's last path segment, no decimals (amounts in base units: a guess
 * would make a typed amount wrong by up to 10^18). Its source is 'placeholder', so clients can tell it from a token the
 * chain described.
 */
export function placeholderToken(denom: string): Token {
	const fields = denomFields(denom)
	const last = denom.replace(/^(cw20|erc20):/, '').split('/').pop() || denom
	return {
		...fields,
		symbol: last.slice(0, 12),
		name: denom,
		decimals: 0,
		verified: false,
		sources: ['placeholder'],
	}
}

/** A logo URL usable in an <img>: http(s) as is, ipfs:// through a public gateway, anything else dropped. */
export function logoUrl(uri: string | undefined): string | undefined {
	if (!uri) return undefined
	if (uri.startsWith('ipfs://')) return `https://ipfs.io/ipfs/${uri.slice(7).replace(/^ipfs\//, '')}`
	return /^https?:\/\//.test(uri) ? uri : undefined
}
