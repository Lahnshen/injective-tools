// The portfolio's token actions: send, CW20 ⇄ bank through Injective's CW20 adapter, and bank denom → ERC-20 lookups
// (MultiVM token pairs). Facts and exact messages: docs/research/injective-tokens.md §1 and §3. The messages themselves
// are in actions-msgs.ts (they need sdk-ts).
import { WINJ_DENOM } from '$lib/features/wrap/winj'
import { lcd, wasmQuery } from '$lib/injective/rpc'
import { INJ_DENOM } from '$lib/injective/config'
import type { Hex } from '$lib/wallet/wallet.svelte'

export const CW20_ADAPTER = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'
/** register_cw20_contract must carry exactly the tokenfactory denom creation fee: 0.1 INJ (more or less is refused). */
export const REGISTER_FEE = 100_000_000_000_000_000n

const ADAPTER_PREFIX = `factory/${CW20_ADAPTER}/`
const CACHE_MS = 5 * 60_000

/** The bank denom the adapter mints for a CW20 contract. */
export const adapterDenom = (cw20: string) => ADAPTER_PREFIX + cw20
/** The CW20 contract behind an adapter denom, or undefined for any other denom. */
export const cw20OfAdapterDenom = (denom: string) => (denom.startsWith(ADAPTER_PREFIX) ? denom.slice(ADAPTER_PREFIX.length) : undefined)
/** The CW20 contract of a token id 'cw20:<inj1…>', or undefined. */
export const cw20OfToken = (denom: string) => (denom.startsWith('cw20:') ? denom.slice(5) : undefined)

/** Memoizes an async lookup for CACHE_MS; a failed lookup is forgotten so the next call tries again. */
function cachedLookup<T>(load: (key: string) => Promise<T>) {
	const cache = new Map<string, { at: number; value: Promise<T> }>()
	return (key: string): Promise<T> => {
		const hit = cache.get(key)
		if (hit && Date.now() - hit.at < CACHE_MS) return hit.value
		const value = load(key)
		cache.set(key, { at: Date.now(), value })
		value.catch(() => cache.delete(key))
		return value
	}
}

const registeredContracts = cachedLookup(async () => new Set(await wasmQuery<string[]>(CW20_ADAPTER, { registered_contracts: {} })))

/** Whether the adapter already knows this CW20 (else converting it must register it first, for REGISTER_FEE). */
export const isRegistered = async (cw20: string) => (await registeredContracts('all')).has(cw20)

/** The ERC-20 address on Injective EVM that shares a bank denom's balance (its token pair), or null when it has none. */
export const erc20Of = cachedLookup(async (bankDenom: string) => {
	const { token_pair } = await lcd<{ token_pair: { erc20_address: Hex } | null }>(
		`/injective/erc20/v1beta1/token_pair_by_denom?bank_denom=${encodeURIComponent(bankDenom)}`,
	)
	return token_pair?.erc20_address ?? null
})

/** What can be done with a wallet token from the portfolio. */
export type ActionKind = 'send' | 'wrap' | 'unwrap' | 'toBank' | 'toCw20' | 'erc20'

/** The dialog actions that apply to a token (Swap and Bridge are links: see TokenActions). */
export function actionsFor(denom: string): ActionKind[] {
	const kinds: ActionKind[] = ['send']
	if (denom === INJ_DENOM) kinds.push('wrap')
	if (denom === WINJ_DENOM) kinds.push('unwrap')
	if (cw20OfToken(denom)) kinds.push('toBank')
	else {
		if (cw20OfAdapterDenom(denom)) kinds.push('toCw20')
		kinds.push('erc20')
	}
	return kinds
}
