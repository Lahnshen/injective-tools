// Token facts read from the chain (LCD): bank denom metadata, the erc20 module's token pairs, CW20 token_info.
import type { Token } from '../../types'
import { lcd, wasmQuery } from '../http'
import { MAX, text } from '../text'
import { denomFields, logoUrl, placeholderToken } from './denoms'

type DenomUnit = { denom: string; exponent: number }
/** cosmos.bank.v1beta1.Metadata, plus Injective's own `decimals` field. */
export type DenomMetadata = { base: string; display: string; name: string; symbol: string; uri: string; denom_units: DenomUnit[]; decimals?: number }

type Page = { pagination?: { next_key?: string | null } | null }

/** Every bank denom metadata (≈5k, paginated by next_key). */
export async function allDenomMetadata(): Promise<DenomMetadata[]> {
	const out: DenomMetadata[] = []
	let key: string | undefined
	do {
		const q = new URLSearchParams({ 'pagination.limit': '1000' })
		if (key) q.set('pagination.key', key)
		const page = await lcd<Page & { metadatas: DenomMetadata[] }>(`/cosmos/bank/v1beta1/denoms_metadata?${q}`, 60_000)
		out.push(...page.metadatas)
		key = page.pagination?.next_key ?? undefined
	} while (key)
	return out
}

/** The metadata of one denom, or undefined when the chain has none. */
export async function denomMetadata(denom: string): Promise<DenomMetadata | undefined> {
	try {
		const res = await lcd<{ metadata?: DenomMetadata }>(`/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=${encodeURIComponent(denom)}`)
		return res.metadata?.base ? res.metadata : undefined
	} catch (err) {
		if (err instanceof Error && / 404\b/.test(err.message)) return undefined
		throw err
	}
}

/**
 * Decimals from metadata: the display unit's exponent; else Injective's `decimals` field; else the largest exponent.
 * 0 when it names no larger unit: amounts are then in base units, as the chain has them. A guess would make a typed
 * amount wrong by up to 10^18.
 */
function metadataDecimals(m: DenomMetadata): number {
	const display = m.denom_units.find((u) => u.denom === m.display)
	if (display && display.exponent > 0) return display.exponent
	if (m.decimals) return m.decimals
	return Math.max(0, ...m.denom_units.map((u) => u.exponent))
}

/** A Token from bank metadata (whoever made the denom wrote it); a missing symbol comes from the denom. */
export function tokenFromMetadata(m: DenomMetadata): Token {
	const displayUnit = m.display && m.display !== m.base && !m.display.includes('/') ? m.display : undefined
	const symbol = text(m.symbol, MAX.symbol) ?? text(displayUnit, MAX.symbol) ?? placeholderToken(m.base).symbol
	const token: Token = {
		...denomFields(m.base),
		symbol,
		name: text(m.name, MAX.name) ?? symbol,
		decimals: metadataDecimals(m),
		verified: false,
		sources: ['chain'],
	}
	const logo = logoUrl(m.uri)
	if (logo) token.logo = logo
	return token
}

/** The erc20 module's token pairs: bank denom → its ERC20 on Injective EVM. Paginated by offset (no next_key). */
export async function erc20TokenPairs(): Promise<Map<string, `0x${string}`>> {
	const pairs = new Map<string, `0x${string}`>()
	const limit = 1000
	for (let offset = 0; ; offset += limit) {
		const page = await lcd<{ token_pairs: { bank_denom: string; erc20_address: `0x${string}` }[] }>(
			`/injective/erc20/v1beta1/all_token_pairs?pagination.limit=${limit}&pagination.offset=${offset}`,
			30_000,
		)
		for (const p of page.token_pairs) pairs.set(p.bank_denom, p.erc20_address)
		if (page.token_pairs.length < limit) return pairs
	}
}

/** A CW20's token_info as a Token ('cw20:<addr>'). */
export async function cw20Token(contract: string): Promise<Token> {
	const info = await wasmQuery<{ name: string; symbol: string; decimals: number }>(contract, { token_info: {} }, 10_000)
	const fields = denomFields(`cw20:${contract}`)
	const symbol = text(info.symbol, MAX.symbol) ?? placeholderToken(fields.denom).symbol
	return { ...fields, symbol, name: text(info.name, MAX.name) ?? symbol, decimals: info.decimals, verified: false, sources: ['chain'] }
}
