// A token in each form the venues name it. One asset can be a bank denom, an ERC-20 on Injective EVM (MultiVM token
// standard: the same balance) and, for CW20s, a CW20 contract plus its adapter denom.
import { getAddress, isAddress } from 'viem'
import { erc20Of as tokenPairOf } from '$lib/features/portfolio/actions'
import type { Token } from '$lib/tokens/types'
import type { Hex } from '$lib/wallet/wallet.svelte'

/** Native INJ in Choice's /route and in EVM calls. */
export const NATIVE: Hex = '0x0000000000000000000000000000000000000000'

/** An `erc20:0x…` denom with its address checksummed, as the bank module spells it; other denoms unchanged. */
export function normalizeDenom(denom: string): string {
	const m = denom.match(/^erc20:(0x[0-9a-fA-F]{40})$/)
	return m ? `erc20:${getAddress(m[1]!)}` : denom
}

/**
 * The token's ERC-20 address on Injective EVM when the token itself is one ('erc20:0x…'), or its paired ERC-20 as the
 * token list has it. For display (balances); what is signed takes chainErc20().
 */
export function erc20Of(t: Token): Hex | undefined {
	const m = t.denom.match(/^erc20:(0x[0-9a-fA-F]{40})$/)
	if (m) return getAddress(m[1]!)
	return t.erc20 && isAddress(t.erc20) ? getAddress(t.erc20) : undefined
}

/** The CW20 contract of a 'cw20:inj1…' token. */
export const cw20Of = (t: Token): string | undefined => (t.denom.startsWith('cw20:') ? t.denom.slice(5) : undefined)

/**
 * The token as a CosmWasm route spends or pays it: 'inj', its bank denom (erc20: denoms checksummed), or a CW20's
 * contract address.
 */
export const wasmForm = (t: Token): string => cw20Of(t) ?? normalizeDenom(t.denom)

/**
 * The token's ERC-20 on Injective EVM as the chain defines it, for anything that will be signed: an 'erc20:0x…' denom's
 * own address, or a bank denom's token pair in the erc20 module (asked of the chain, cached per denom). Undefined for
 * native INJ, a CW20, and a bank denom without a pair: no list or API (the token list, Choice) decides which ERC-20 a
 * swap spends or approves.
 */
export async function chainErc20(t: Token): Promise<Hex | undefined> {
	const own = t.denom.match(/^erc20:(0x[0-9a-fA-F]{40})$/)
	if (own) return getAddress(own[1]!)
	if (t.denom === 'inj' || t.denom.startsWith('cw20:')) return undefined
	const pair = await tokenPairOf(t.denom)
	return pair && isAddress(pair) ? getAddress(pair) : undefined
}

/**
 * The token as Choice's /route takes it (docs/research/choice.md §5): native INJ is the zero address, an ERC-20 its
 * address, a CW20 its inj1… contract, and any other bank denom its MultiVM ERC-20 (chainErc20). A bank denom with no
 * token pair is passed as the denom: Choice routes those on CosmWasm only.
 */
export async function routeForm(t: Token): Promise<string> {
	if (t.denom === 'inj') return NATIVE
	const cw20 = cw20Of(t)
	if (cw20) return cw20
	return (await chainErc20(t)) ?? t.denom
}

/** Whether two token forms name the same thing (0x addresses compare without case). */
export const sameForm = (a: string, b: string) => (a.startsWith('0x') && b.startsWith('0x') ? a.toLowerCase() === b.toLowerCase() : a === b)
