// Reading a message's fields safely: the LCD gives plain JSON, and nothing in it is trusted to have the shape it should.
export type Value = Record<string, unknown>

export const isObj = (x: unknown): x is Value => !!x && typeof x === 'object' && !Array.isArray(x)

/** A field as a string ('' when missing; numbers and booleans as text). */
export function str(o: unknown, key: string): string {
	const v = isObj(o) ? o[key] : undefined
	return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
}

/** A field as an object ({} when missing). */
export const obj = (o: unknown, key: string): Value => (isObj(o) && isObj(o[key]) ? (o[key] as Value) : {})

/** A field as a list ([] when missing; a lone object as a list of one). */
export function arr(o: unknown, key: string): unknown[] {
	const v = isObj(o) ? o[key] : undefined
	return Array.isArray(v) ? v : isObj(v) ? [v] : []
}

/** The objects in a list field. */
export const objs = (o: unknown, key: string): Value[] => arr(o, key).filter(isObj)

/** The strings in a list field. */
export const strs = (o: unknown, key: string): string[] => arr(o, key).filter((x): x is string => typeof x === 'string')

export type Coin = { denom: string; amount: string }

/** A list of coins ({denom, amount}) from a field; junk left out. */
export const coinsOf = (o: unknown, key: string): Coin[] =>
	objs(o, key)
		.map((c) => ({ denom: str(c, 'denom'), amount: str(c, 'amount') }))
		.filter((c) => c.denom && /^\d+$/.test(c.amount))

/** Unset in the way update messages leave what they don't change: null, '', 0, 'Unspecified', 'NoUpdate', {} of those. */
function unset(v: unknown): boolean {
	if (v === null || v === undefined || v === '' || v === false) return true
	if (typeof v === 'string') return /^(0(\.0+)?|Unspecified|NoUpdate|CM_ELIGIBILITY_UNSPECIFIED|UNSPECIFIED)$/i.test(v.trim())
	if (typeof v === 'number') return v === 0
	if (Array.isArray(v)) return v.every(unset)
	if (isObj(v)) return Object.values(v).every(unset)
	return false
}
