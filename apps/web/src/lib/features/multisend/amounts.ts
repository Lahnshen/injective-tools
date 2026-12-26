// Amounts as people and spreadsheets write them. Lists come in two units: tokens (7.58 INJ) and, from reward sheets and
// chain tools, base units (7580000000000000000). Read as whole tokens the second kind asks for quintillions; read right,
// it's an ordinary payout. baseUnits() tells which one a list is.
import { toHuman } from '../../format'
import type { Token } from '../../tokens/types'

/**
 * An amount as typed → a plain decimal ("1234.5"), or why it isn't one. Spaces and '_' are dropped; "1,000.5" and
 * "1,000,000" have thousands commas, "1000,5" a decimal comma; "1,000" could be either. No signs or exponents.
 */
export function readAmount(text: string): { amount: string } | { error: string } {
	const s = text.replace(/[\s_]/g, '')
	if (/^(\d+\.?\d*|\.\d+)$/.test(s)) return { amount: s }
	if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) {
		if (s.includes('.') || s.indexOf(',') !== s.lastIndexOf(',')) return { amount: s.replace(/,/g, '') }
		return { error: `Use ${s.replace(',', '')} or ${s.replace(',', '.')}` }
	}
	if (/^\d+,\d+$/.test(s)) return { amount: s.replace(',', '.') }
	return { error: 'Invalid amount' }
}

export const decimalsMessage = (token: Token) =>
	token.decimals === 0 ? `${token.symbol} has no decimals` : `${token.symbol} has ${token.decimals} decimal${token.decimals === 1 ? '' : 's'}`

/** "7.58E+18", as spreadsheets save long numbers → "7580000000000000000"; undefined for anything else. */
export function fromExponent(text: string): string | undefined {
	const match = text.match(/^(\d+)(?:\.(\d+))?e([+-]?\d{1,2})$/i)
	if (!match) return
	const [, whole, fraction = '', exponent] = match
	const digits = whole + fraction
	const point = whole.length + Number(exponent)
	const moved = point <= 0 ? `0.${'0'.repeat(-point)}${digits}` : point >= digits.length ? digits.padEnd(point, '0') : `${digits.slice(0, point)}.${digits.slice(point)}`
	return moved.replace(/^0+(?=\d)/, '')
}

/** More whole tokens than any token has: a list that adds up to more can only be in base units. */
const MOST_TOKENS = 10n ** 15n

/**
 * Whether these amounts can be base units of a token with `decimals`: 'certain' when they can't be whole tokens (they
 * add up to more than any token has), 'possible' when both readings make sense. Undefined when they can't: one has a
 * fraction, or would be dust next to the others. Amounts that can't be read, and zeros, are left out.
 */
export function baseUnits(amounts: string[], decimals: number): 'certain' | 'possible' | undefined {
	if (!decimals) return
	const token = 10n ** BigInt(decimals)
	let total = 0n
	let least: bigint | undefined
	let most = 0n
	for (const text of amounts) {
		const n = wholeAmount(text)
		if (n === 'fraction') return
		if (!n) continue
		total += n
		if (least === undefined || n < least) least = n
		if (n > most) most = n
	}
	if (least === undefined) return
	// The smallest payment: at least a millionth of a token, or a thousandth when it's a guess (which also takes one of a
	// token or more).
	if (total > MOST_TOKENS) return least * 1_000_000n >= token ? 'certain' : undefined
	return least * 1_000n >= token && most >= token ? 'possible' : undefined
}

/** An amount in base units as written ("7580000000000000000") → in tokens ("7.58"); anything else as it is. */
export function fromBaseUnits(text: string, decimals: number): string {
	const n = wholeAmount(text)
	return typeof n === 'bigint' ? toHuman(n, decimals) : text
}

function wholeAmount(text: string): bigint | 'fraction' | undefined {
	const read = readAmount(text)
	if ('error' in read) return
	const [whole, fraction = ''] = read.amount.split('.')
	return /[1-9]/.test(fraction) ? 'fraction' : BigInt(whole || '0')
}
