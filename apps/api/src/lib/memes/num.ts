// Exact decimal strings from integers: prices and amounts leave the API as strings so no float rounding reaches the UI.

/** Base units to a decimal string ("1234.5"), without rounding. */
export function fromBase(raw: bigint, decimals: number): string {
	const negative = raw < 0n
	const abs = negative ? -raw : raw
	const base = 10n ** BigInt(decimals)
	const frac = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '')
	return `${negative ? '-' : ''}${abs / base}${frac ? '.' + frac : ''}`
}

/** num / den as a decimal string with up to `scale` decimals (truncated); '0' when den is 0. */
export function ratio(num: bigint, den: bigint, scale = 24): string {
	if (den === 0n) return '0'
	return fromBase((num * 10n ** BigInt(scale)) / den, scale)
}

/**
 * Price of one whole token in whole quote units: quoteRaw / tokenRaw, normalised for both decimals.
 * (quoteRaw / 10^qd) / (tokenRaw / 10^td) = quoteRaw · 10^(td − qd) / tokenRaw.
 */
export function unitPrice(quoteRaw: bigint, quoteDecimals: number, tokenRaw: bigint, tokenDecimals = 18): string {
	const shift = tokenDecimals - quoteDecimals
	return shift >= 0 ? ratio(quoteRaw * 10n ** BigInt(shift), tokenRaw) : ratio(quoteRaw, tokenRaw * 10n ** BigInt(-shift))
}

/** A decimal string as a number, for USD maths and sorting only (never for amounts sent on chain). */
export const num = (s: string | undefined) => (s === undefined ? undefined : Number(s))

/** Rounds a percentage to 2 decimals and clamps it to 0–100. */
export const pct = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100) / 100))
