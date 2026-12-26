// Exact decimal arithmetic for the strings that go into an RFQ request: quantity, margin and worst price must be
// tick-quantized canonical decimals ("0.05", never "0.050" or 5e-2), and the makers sign the exact strings, so no JS
// float may touch them. A decimal is a bigint scaled by 10^18.

const DECIMALS = 18
const ONE = 10n ** BigInt(DECIMALS)

export type Dec = bigint

/** A decimal string ("12.5", "-0.001", "3") to a Dec; digits past the 18th decimal are cut. Undefined when invalid. */
export function dec(text: string | number): Dec | undefined {
	const s = String(text).trim()
	const match = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s)
	if (!match || (!match[2] && !match[3])) return undefined
	const [, sign, whole = '', frac = ''] = match
	const value = BigInt(whole || '0') * ONE + BigInt((frac + '0'.repeat(DECIMALS)).slice(0, DECIMALS) || '0')
	return sign ? -value : value
}

/** Like dec(), for values known to be valid (ticks from the market list); throws otherwise. */
export function decOf(text: string | number): Dec {
	const value = dec(text)
	if (value === undefined) throw new Error(`Not a decimal: ${text}`)
	return value
}

/** The canonical decimal string: no exponent, no trailing zeros, no trailing dot, "0" for zero. */
export function str(value: Dec): string {
	const negative = value < 0n
	const abs = negative ? -value : value
	const whole = abs / ONE
	const frac = (abs % ONE).toString().padStart(DECIMALS, '0').replace(/0+$/, '')
	return `${negative && abs !== 0n ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

/** For display only (formatting, charts). */
export const num = (value: Dec): number => Number(str(value))

/** a × b, rounded down. */
export const mul = (a: Dec, b: Dec): Dec => (a * b) / ONE
/** a ÷ b, rounded toward zero. */
export const div = (a: Dec, b: Dec): Dec => (a * ONE) / b

/** The largest multiple of tick ≤ value (for positive values). */
export const floorTo = (value: Dec, tick: Dec): Dec => (value / tick) * tick
/** The smallest multiple of tick ≥ value (for positive values). */
export const ceilTo = (value: Dec, tick: Dec): Dec => {
	const down = floorTo(value, tick)
	return down === value ? down : down + tick
}

/** A tick from a number of decimals: 6 → 0.000001. */
export const tickOf = (decimals: number): Dec => ONE / 10n ** BigInt(decimals)

export const min = (a: Dec, b: Dec): Dec => (a < b ? a : b)
export const max = (a: Dec, b: Dec): Dec => (a > b ? a : b)
export const ZERO: Dec = 0n
