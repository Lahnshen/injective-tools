// Anyone can create a token and call it INJ or USDT. An unlisted token that takes a listed token's symbol is marked
// where people go by that symbol: the explorer's amounts and tables, a swap.
import { tokens } from './tokens.svelte'
import type { Token } from './types'

/** Capitals (and signs) that look like a Latin capital, by that capital: Cyrillic ones first, then Greek. */
const LOOKALIKES: Record<string, string> = {
	A: 'АΑ', B: 'ВΒ', C: 'СϹ', E: 'ЕΕ', H: 'НΗ', I: 'ІӀΙ', J: 'ЈͿ', K: 'КΚ', M: 'МΜ', N: 'Ν', O: 'ОΟ',
	P: 'РΡ', Q: 'Ԛ', S: 'Ѕ', T: 'ТΤ₮', W: 'Ԝ', X: 'ХΧ', Y: 'УҮΥ', Z: 'Ζ',
}
const latin = new Map(Object.entries(LOOKALIKES).flatMap(([capital, others]) => [...others].map((c) => [c, capital] as const)))

/** A symbol the way it reads: capitals, look-alikes as Latin letters, without accents, spaces, "$" and what draws nothing. */
export const asRead = (symbol: string): string =>
	[...symbol.normalize('NFKD').replace(/[\p{C}\p{M}\p{Z}$]/gu, '').toUpperCase()].map((c) => latin.get(c) ?? c).join('')

/** The listed (verified) tokens: their symbols as they read, and the contracts that are them in another form. */
type Listed = { list: Token[]; symbols: Set<string>; contracts: Set<string> }
let cache: Listed | undefined

const contractsOf = (t: Token) => [t.cw20, t.erc20?.toLowerCase()].filter((c) => c !== undefined)

/** Built again when the registry changes; reading it makes the caller depend on the registry. */
function listed(): Listed {
	const list = tokens.list
	if (cache?.list !== list) {
		const verified = list.filter((t) => t.verified)
		cache = { list, symbols: new Set(verified.map((t) => asRead(t.symbol))), contracts: new Set(verified.flatMap(contractsOf)) }
	}
	return cache
}

/**
 * Whether a token isn't listed but reads like one that is. Another form of a listed token (the CW20 behind its bank
 * denom, the ERC-20 that shares its balance) isn't a copy of it.
 */
export function copycat(token: Token): boolean {
	if (token.verified) return false
	const { symbols, contracts } = listed()
	// A small L reads as a capital i: "lNJ".
	const reads = [token.symbol, token.symbol.replace(/l/g, 'I')].map(asRead)
	return reads.some((s) => s && symbols.has(s)) && !contractsOf(token).some((c) => contracts.has(c))
}
