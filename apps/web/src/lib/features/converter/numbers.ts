// Numbers as people paste them ("1,500,000", "1 500 000", "1_000", "1.5e18"), made exact: a decimal string, never a float,
// so an amount of 10^30 base units comes out to the last digit.

/** The number written, as an exact decimal without exponent or grouping ("1.5e3" → "1500"); undefined when it isn't one. */
export function parseNumber(input: string): string | undefined {
	let text = input.trim().replace(/^\+/, '').replace(/[_ ]/g, '')
	// Commas group thousands ("1,500,000.5"); a comma anywhere else ("1,5") is refused rather than guessed.
	if (text.includes(',')) {
		if (!/^\d{1,3}(,\d{3})+(\.\d*)?(e[+-]?\d+)?$/i.test(text)) return
		text = text.replace(/,/g, '')
	}
	const match = text.match(/^(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i)
	if (!match) return
	const [, whole = '', frac = '', exp = '0'] = match
	if (!whole && !frac) return
	const shift = Number(exp)
	// 10^400 is no amount anyone means; it would only make a huge string.
	if (!Number.isFinite(shift) || Math.abs(shift) > 200) return
	const digits = whole + frac
	const point = whole.length + shift
	const intPart = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0')
	const fracPart = point < 0 ? '0'.repeat(-point) + digits : digits.slice(Math.max(point, 0))
	const int = intPart.replace(/^0+(?=\d)/, '') || '0'
	const dec = fracPart.replace(/0+$/, '')
	return dec ? `${int}.${dec}` : int
}

/** Whether a number typed is in base units or in whole tokens: a whole number of at least one token's worth of base units
 *  is likelier base units ("1e18" INJ, "1500000" USDC); anything else, tokens. */
export function readAs(number: string, decimals: number): 'base' | 'tokens' {
	if (!decimals || number.includes('.')) return 'tokens'
	return BigInt(number) >= 10n ** BigInt(decimals) ? 'base' : 'tokens'
}
