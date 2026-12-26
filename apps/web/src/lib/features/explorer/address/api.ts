// Blockscout reads for an address page's EVM side: the address in full (creator, implementation, token), its tab
// counters, and the shapes of the lists it pages through (transactions, token transfers, balances, internal calls).
// Lists are paged with evm.ts's blockscoutPage(); this module only adds what that module doesn't cover.
import type { Hex } from 'viem'
import { toHuman } from '$lib/format'
import { tokens } from '$lib/tokens/tokens.svelte'
import { blockscout, blockscoutAddress, type BsAddress, type BsAddressInfo, type BsTokenInfo } from '../evm'
import { registryToken } from '../evm-token'

export type { BsTokenInfo }

/** /addresses/<address> in full: who deployed a contract, and a proxy's implementations. */
export type AddressInfo = Omit<BsAddressInfo, 'token' | 'implementations'> & {
	creator_address_hash: Hex | null
	creation_transaction_hash: Hex | null
	/** Set on a proxy ('eip1967', 'eip1167', …). */
	proxy_type: string | null
	implementations?: { address_hash: Hex; name: string | null }[]
	/** Set when the address is a token contract. */
	token: BsTokenInfo | null
}

export const addressInfo = (address: string, signal?: AbortSignal) => blockscoutAddress(address, signal) as Promise<AddressInfo | undefined>

/** How many items each of an address's lists has. Blockscout stops counting at 51: 51 means "more than 50". */
export type TabCounters = {
	transactions_count: number
	token_transfers_count: number
	token_balances_count: number
	internal_transactions_count: number
}

export const tabCounters = (address: string, signal?: AbortSignal) => blockscout<TabCounters>(`/addresses/${address}/tabs-counters`, signal)

/** An address's exact counts (decimal strings): an EVM contract's transactions, which the indexer doesn't list. */
export type AddressCounters = { transactions_count: string }

export const addressCounters = (address: string, signal?: AbortSignal) => blockscout<AddressCounters>(`/addresses/${address}/counters`, signal)

/** A token contract's exact counts (decimal strings). */
export type TokenCounters = { transfers_count: string; token_holders_count: string }

export const tokenCounters = (address: string, signal?: AbortSignal) => blockscout<TokenCounters>(`/tokens/${address}/counters`, signal)

/** A count for a tab: "50+" at Blockscout's cap (capped counters only), else compact ("3.5M"). */
export function countLabel(n: number | string | null | undefined, capped = false): string | undefined {
	if (n === null || n === undefined || n === '') return undefined
	const value = Number(n)
	if (!Number.isFinite(value)) return undefined
	if (capped && value > 50) return '50+'
	return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

// ---- List items -------------------------------------------------------------------------------------------------

/** One of an address's EVM transactions. Pending ones have no block or time yet. */
export type BsTxItem = {
	hash: Hex
	block_number: number | null
	timestamp: string | null
	from: BsAddress
	to: BsAddress | null
	created_contract: BsAddress | null
	/** Decoded name, else the 4-byte selector; null for a plain transfer. */
	method: string | null
	decoded_input: { method_call: string } | null
	/** Wei. */
	value: string
	gas_limit: string
	/** Null on a legacy transaction, whose gas_price is what it offered. */
	max_fee_per_gas: string | null
	gas_price: string | null
	/** 'ok' | 'error'; null while pending. */
	status: string | null
	/** Why it failed ('Reverted', 'out of gas'…). */
	result: string
}

/** One token transfer, as an address's or a token's transfer list gives it. */
export type BsTransferItem = {
	transaction_hash: Hex
	log_index: number
	block_number: number
	timestamp: string | null
	/** 'token_transfer', 'token_minting', 'token_burning', 'token_spawning'. */
	type: string
	method: string | null
	from: BsAddress
	to: BsAddress
	token: BsTokenInfo
	total: { value?: string; decimals?: string | null; token_id?: string } | null
}

/** A fungible balance: one token and how much of it (base units). */
export type BsBalanceItem = { token: BsTokenInfo; value: string }

/** An NFT collection the address holds: how many, and the first of its items. */
export type BsCollectionItem = { token: BsTokenInfo; amount: string; token_instances: { id: string; value?: string | null }[] }

/** A call or creation made inside a transaction. */
export type BsInternalItem = {
	transaction_hash: Hex
	index: number
	block_number: number
	timestamp: string | null
	/** 'call', 'create', 'create2', 'delegatecall', 'staticcall', 'selfdestruct'… */
	type: string
	from: BsAddress
	to: BsAddress | null
	created_contract: BsAddress | null
	/** Wei. */
	value: string
	success: boolean
	error: string | null
}

// ---- Helpers ----------------------------------------------------------------------------------------------------

const sameAddress = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

export type Direction = 'in' | 'out' | 'self'

/** Which way something moved relative to `self`: out of it, into it, or both (to itself). */
export function direction(self: string, from: string, to: string | null | undefined): Direction {
	const out = sameAddress(from, self)
	const into = sameAddress(to, self)
	return out && into ? 'self' : out ? 'out' : 'in'
}

/** A Blockscout timestamp in ms; undefined while pending. */
export const timeOf = (timestamp: string | null) => (timestamp ? Date.parse(timestamp) : undefined)

/** USD per whole token: Blockscout's rate, else the app's price for the same token. */
export function priceOf(t: BsTokenInfo): number | undefined {
	const rate = t.exchange_rate ? Number(t.exchange_rate) : NaN
	if (Number.isFinite(rate) && rate > 0) return rate
	const known = registryToken(t.address_hash)
	return known ? tokens.prices[known.denom] : undefined
}

/** USD value of a raw amount of a fungible token, when it has a price. */
export function usdOf(t: BsTokenInfo, raw: string): number | undefined {
	const price = priceOf(t)
	return price === undefined || !/^\d+$/.test(raw) ? undefined : Number(toHuman(raw, Number(t.decimals ?? 0))) * price
}
