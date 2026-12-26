// The explorer search's suggestions for text that is no hash, height or address. First what the app knows itself, at
// once: its tokens that have a contract to open (ERC-20 or CW20), the contracts it names, the validators by moniker.
// Then what Blockscout's search by name adds (tokens, verified contracts, labelled addresses on Injective EVM), when it
// answers.
import type { Token } from '$lib/tokens/types'
import { blockscoutPage } from '../evm'

export const MAX_RESULTS = 8

export type SearchResult = {
	/** What the result opens: 0x… or inj1… (a CW20, a CosmWasm contract), injvaloper… (a validator). */
	address: string
	kind: 'token' | 'contract' | 'address' | 'validator'
	name: string
	/** Tokens only. */
	symbol?: string
	/** Tokens only: ERC-20, ERC-721, ERC-1155, CW20… */
	tokenType?: string
	icon?: string
	/** The app's own token, when the result is one (its logo, whether it's listed). */
	token?: Token
	verified: boolean
}

// --- What the app knows ------------------------------------------------------------------------------------------------

export type Known = {
	tokens: Token[]
	/** Contracts by address (EVM_NAMES, KNOWN_CONTRACTS). */
	names: Record<string, string>
	validators: { operatorAddress: string; moniker: string }[]
}

/** How well `text` matches `query` (lower case): 0 the same, 1 starts with it, 2 holds it, undefined not at all. */
function quality(text: string | undefined, query: string): number | undefined {
	const t = text?.trim().toLowerCase()
	if (!t) return
	return t === query ? 0 : t.startsWith(query) ? 1 : t.includes(query) ? 2 : undefined
}

const best = (...qs: (number | undefined)[]) => {
	const known = qs.filter((q): q is number => q !== undefined)
	return known.length ? Math.min(...known) : undefined
}

/**
 * What the app knows whose name matches `query`, best first: listed tokens, named contracts and validators before
 * unlisted tokens; within those, the same name (an exact symbol) before one that starts with the text, before one that
 * holds it. One per address, at most MAX_RESULTS.
 */
export function localResults(query: string, known: Known): SearchResult[] {
	const q = query.trim().toLowerCase()
	if (!q) return []
	type Ranked = { result: SearchResult; listed: boolean; quality: number; group: number }
	const ranked: Ranked[] = []
	for (const t of known.tokens) {
		const address = t.erc20 ?? t.cw20
		if (!address) continue
		// Only an exact symbol ranks as the same name: a token named "USDC" with another symbol comes after it.
		const byName = quality(t.name, q)
		const match = best(quality(t.symbol, q), byName === 0 ? 1 : byName)
		if (match === undefined) continue
		ranked.push({
			result: { address, kind: 'token', name: t.name || t.symbol, symbol: t.symbol, tokenType: t.erc20 ? 'ERC-20' : 'CW20', icon: t.logo, token: t, verified: t.verified },
			listed: t.verified,
			quality: match,
			group: 0,
		})
	}
	for (const [address, name] of Object.entries(known.names)) {
		const match = quality(name, q)
		if (match !== undefined) ranked.push({ result: { address, kind: 'contract', name, verified: false }, listed: true, quality: match, group: 1 })
	}
	for (const v of known.validators) {
		const match = quality(v.moniker, q)
		if (match !== undefined) ranked.push({ result: { address: v.operatorAddress, kind: 'validator', name: v.moniker.trim(), verified: false }, listed: true, quality: match, group: 2 })
	}
	ranked.sort((a, b) => Number(b.listed) - Number(a.listed) || a.quality - b.quality || a.group - b.group || a.result.name.length - b.result.name.length)
	return merged(
		ranked.map((r) => r.result),
		[],
	)
}

/** The first list, then what the second adds at addresses not yet there; at most MAX_RESULTS. */
export function merged(first: SearchResult[], more: SearchResult[]): SearchResult[] {
	const seen = new Set<string>()
	const out: SearchResult[] = []
	for (const r of [...first, ...more]) {
		const key = r.address.toLowerCase()
		if (seen.has(key)) continue
		seen.add(key)
		out.push(r)
		if (out.length === MAX_RESULTS) break
	}
	return out
}

// --- Blockscout --------------------------------------------------------------------------------------------------------

type BsSearchItem = {
	/** token, contract, address, label, ens_domain, block, transaction… */
	type: string
	address_hash?: string
	name?: string | null
	symbol?: string | null
	token_type?: string
	icon_url?: string | null
	is_smart_contract_verified?: boolean | null
	reputation?: string
}

function result(item: BsSearchItem): SearchResult | undefined {
	// ENS names resolve on Ethereum, not here; scam-flagged tokens would only mislead.
	if (!item.address_hash || item.type === 'ens_domain' || item.reputation === 'scam') return
	const kind = item.type === 'token' ? 'token' : item.type === 'contract' ? 'contract' : 'address'
	const name = item.name || item.symbol
	if (!name) return
	return {
		address: item.address_hash,
		kind,
		name,
		symbol: kind === 'token' ? (item.symbol ?? undefined) : undefined,
		tokenType: kind === 'token' ? item.token_type : undefined,
		icon: item.icon_url ?? undefined,
		verified: !!item.is_smart_contract_verified,
	}
}

/** Tokens, contracts and labelled addresses Blockscout knows by a name matching `query`, in its order, one per address. */
export async function searchNames(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
	const { items } = await blockscoutPage<BsSearchItem>(`/search?q=${encodeURIComponent(query.trim())}`, undefined, signal)
	return merged(
		items.flatMap((item) => result(item) ?? []),
		[],
	)
}
