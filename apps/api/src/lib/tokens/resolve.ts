// Tokens for arbitrary denoms: the registry, else the chain (bank metadata, CW20 token_info, ERC-20 contract), else a
// placeholder when the chain says the denom or contract doesn't exist.
import { encodeFunctionData, erc20Abi, hexToBigInt, type Hex } from 'viem'
import type { Token } from '../../types'
import { BLOCKSCOUT } from '../blockscout'
import { cached } from '../cache'
import { evmRpc, getJson, UpstreamError } from '../http'
import { MAX, text } from '../text'
import { ethCalls, evmText } from './balances'
import { cw20Token, denomMetadata, tokenFromMetadata } from './chain'
import { cw20Of, denomFields, erc20Of, logoUrl, placeholderToken } from './denoms'
import { getRegistry } from './registry'
import { mapLimit } from './util'

export const RESOLVE_MAX = 100
/** Denoms outside the registry cost chain reads, so GET /resolve looks up at most this many per request (the web asks for no more at once). */
export const RESOLVE_UNKNOWN_MAX = 5
/** The most looked up for the server's own lists (a BuyBack basket, a lending market), which no request can choose. */
const LOOKUP_MAX = 20
const RESOLVE_TTL_MS = 60 * 60_000

/**
 * One denom not in the registry, built from the chain (cached 1 h per denom). A placeholder (no symbol, no decimals) only
 * when the chain answered that it knows nothing of the denom or contract: any other failure (LCD busy, timeout) throws
 * and caches nothing.
 */
function fromChain(denom: string): Promise<Token> {
	return cached(`tokens:resolve:${denom}`, RESOLVE_TTL_MS, async () => {
		const cw20 = denom.startsWith('cw20:') ? cw20Of(denom) : undefined
		if (cw20) return cw20Token(cw20).catch(placeholderIfMissing(denom))
		const erc20 = erc20Of(denom)
		if (erc20) return evmToken(denom, erc20)
		const meta = await denomMetadata(denom) // undefined when the chain answers 404
		return meta ? tokenFromMetadata(meta) : placeholderToken(denom)
	})
}

/** A placeholder when the LCD answered that the contract doesn't exist (wasm's "no such contract", a 500); else rethrows. */
const placeholderIfMissing = (denom: string) => (err: unknown) => {
	if (err instanceof UpstreamError && / 404\b|no such contract/.test(err.message)) return placeholderToken(denom)
	throw err
}

/**
 * An 'erc20:0x…' token from its contract: name, symbol and decimals in one EVM RPC batch, logo from Blockscout's
 * icon_url. Works for plain ERC-20s (no bank metadata) and MultiVM ones alike.
 */
async function evmToken(denom: string, address: Hex): Promise<Token> {
	const calls = (['name', 'symbol', 'decimals'] as const).map((functionName) => ({ to: address, data: encodeFunctionData({ abi: erc20Abi, functionName }) }))
	const [[name, symbol, decimals], icon] = await Promise.all([
		ethCalls(calls),
		getJson<{ icon_url?: string | null }>(`${BLOCKSCOUT}/api/v2/tokens/${address}`, {}, 5_000).then((t) => t.icon_url ?? undefined, () => undefined),
	])
	if (!decimals || hexToBigInt(decimals) > 255n) {
		// No decimals: a placeholder only when there's no contract at all; the RPC failing or a contract that isn't an
		// ERC-20 isn't an answer to cache.
		if ((await evmRpc<Hex>('eth_getCode', [address, 'latest'])) === '0x') return placeholderToken(denom)
		throw new Error(`${address} has no ERC-20 decimals`)
	}
	const sym = text(evmText(symbol), MAX.symbol) ?? placeholderToken(denom).symbol
	const token: Token = { ...denomFields(denom), symbol: sym, name: text(evmText(name), MAX.name) ?? sym, decimals: Number(hexToBigInt(decimals)), verified: false, sources: ['chain'] }
	const logo = logoUrl(icon)
	if (logo) token.logo = logo
	return token
}

/**
 * Tokens for `denoms` in the same order. Only the first `max` denoms outside the registry are looked up on the chain (8
 * at a time). Undefined for the others, and for one the chain couldn't answer for right now.
 */
export async function lookupTokens(denoms: string[], max = LOOKUP_MAX): Promise<(Token | undefined)[]> {
	const { byDenom } = await getRegistry()
	const lookUp = new Set(denoms.filter((d) => !byDenom.has(d)).slice(0, max))
	return mapLimit(denoms, 8, async (denom) => {
		const known = byDenom.get(denom)
		if (known || !lookUp.has(denom)) return known
		return fromChain(denom).catch((err) => {
			console.warn(`token ${denom} unresolved for now:`, err instanceof Error ? err.message : err)
			return undefined
		})
	})
}
