// Number and address formatting shared by every page. Amounts on chain are integers in base units (strings or bigints);
// the UI shows them in human units.

/** Base units (integer string/bigint) to a human decimal string, without rounding. */
export function toHuman(raw: string | bigint | number, decimals: number): string {
	const value = BigInt(typeof raw === 'number' ? Math.trunc(raw) : raw || 0)
	const negative = value < 0n
	const abs = negative ? -value : value
	const base = 10n ** BigInt(decimals)
	const whole = abs / base
	const frac = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '')
	return `${negative ? '-' : ''}${whole}${frac ? '.' + frac : ''}`
}

/** Thousands separators out: "1,234.5" → "1234.5". A comma anywhere else stays, so that "1,5" is refused, not read as 15. */
export const ungroup = (text: string) => (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(text) ? text.replace(/,/g, '') : text)

/** A human decimal string to base units (bigint). Returns undefined for invalid input. Extra decimals are cut off. */
export function toBase(amount: string, decimals: number): bigint | undefined {
	const text = ungroup(amount.trim())
	if (!/^\d*\.?\d*$/.test(text) || text === '' || text === '.') return undefined
	const [whole = '0', frac = ''] = text.split('.')
	return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0')
}

/**
 * Human-friendly amount: up to `max` significant decimals, thousands separators, compact for huge numbers. Cut off, never
 * rounded up: a balance of 0.99999 shows 0.9999, not a 1 that Max then can't send.
 */
export function fmtAmount(value: number | string | undefined, max = 4): string {
	if (value === undefined || value === null || value === '') return '–'
	const n = typeof value === 'string' ? Number(value) : value
	if (!Number.isFinite(n)) return '–'
	if (n === 0) return '0'
	const abs = Math.abs(n)
	const cut = { roundingMode: 'trunc' } as const
	if (abs >= 1e9) return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2, ...cut }).format(n)
	if (abs >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: abs >= 1000 ? 2 : max, ...cut })
	// Dust: a floor, not "1.39e-13" (exponents read as noise next to the other amounts).
	if (abs < 1e-8) return n < 0 ? '-<0.00000001' : '<0.00000001'
	return n.toLocaleString('en-US', { maximumSignificantDigits: max, ...cut })
}

/** An amount of the token a market is quoted in: both decimals, so a column's figures line up ("27.40"); dust as fmtAmount. */
export const fmtQuote = (value: number): string =>
	Math.abs(value) >= 0.01 && Math.abs(value) < 1e9 ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'trunc' }) : fmtAmount(value, 2)

/** An amount where there's little room: from 100,000 on in thousands or millions ("123.45K", "951.53M"). The exact one goes in a `title`. */
export function fmtBrief(value: number | string, max = 4): string {
	const n = Number(value)
	return Math.abs(n) >= 1e5 ? Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2, roundingMode: 'trunc' }).format(n) : fmtAmount(n, max)
}

/** Raw base units to a formatted human amount. */
export const fmtRaw = (raw: string | bigint, decimals: number, max = 4) => fmtAmount(toHuman(raw, decimals), max)

/** US dollars: $1,234.56, <$0.01. `compact`, for figures where the size is what matters: $0, $12.50, $69.96K, $1.24M. */
export function fmtUsd(value: number | undefined, { compact = false } = {}): string {
	if (value === undefined || !Number.isFinite(value)) return '–'
	// Under a cent either way: "-<$0.01" reads oddly, and a P&L shows its sign by colour.
	if (value !== 0 && Math.abs(value) < 0.01) return '<$0.01'
	if (compact && value === 0) return '$0'
	if (compact && Math.abs(value) >= 1000) return Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(value)
	return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * An amount that may be dust (rewards, interest, leftovers): 4 significant digits, 2 below 0.01, so a few wei read
 * "0.000000095" rather than a long run of digits (fmtAmount's floor still applies under 0.00000001). Put the exact
 * value (toHuman) in a title next to it.
 */
export function fmtSmall(value: number | string | undefined): string {
	const n = Number(value)
	return fmtAmount(value, n !== 0 && Math.abs(n) < 0.01 ? 2 : 4)
}

/** A price: more decimals for small prices. */
export function fmtPrice(value: number | undefined): string {
	if (value === undefined || !Number.isFinite(value)) return '–'
	if (value === 0) return '0'
	if (Math.abs(value) >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: Math.abs(value) >= 1000 ? 2 : 4 })
	return value.toLocaleString('en-US', { maximumSignificantDigits: 4 })
}

/** A ratio as a percentage (0.1234 → 12.34%). Not toFixed: it switches to exponent notation from 1e21. */
export function fmtPct(value: number | undefined, digits = 2): string {
	if (value === undefined || !Number.isFinite(value * 100)) return '–'
	// `|| 0` turns -0 into 0, which toFixed printed without a sign too.
	return `${(value * 100 || 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })}%`
}

/** A share of a whole: "54%", "9.4%", "<0.1%" for what's there but hardly, and "100%" only for all of it. */
export function fmtShare(part: number | undefined): string {
	if (part === undefined || !(part > 0 && part < 1)) return fmtPct(part, 0)
	if (part < 0.001) return '<0.1%'
	return fmtPct(Math.min(part, 0.999), part < 0.1 || part > 0.99 ? 1 : 0)
}

/** An address or a hash with its middle cut out: inj1ab…wxyz. */
export const short = (address?: string, head = 6, tail = 4) => (!address ? '' : address.length <= head + tail + 1 ? address : `${address.slice(0, head)}…${address.slice(-tail)}`)
