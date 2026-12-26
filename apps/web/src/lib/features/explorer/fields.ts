// How a message's decoded value is shown as fields: which values are coins, which are empty, and how keys read.
import type { Coin } from './api'

/** A { denom, amount } coin (amount in base units; a DecCoin has a fraction). */
export const isCoin = (v: unknown): v is Coin => {
	if (!v || typeof v !== 'object' || Array.isArray(v)) return false
	const o = v as Record<string, unknown>
	return Object.keys(o).length === 2 && typeof o.denom === 'string' && typeof o.amount === 'string' && /^\d+(\.\d+)?$/.test(o.amount)
}

export const isCoinList = (v: unknown): v is Coin[] => Array.isArray(v) && v.length > 0 && v.every(isCoin)

export type Scalar = string | number | boolean
export const isScalar = (v: unknown): v is Scalar => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'

/** Nothing worth a row: null, '', [] or {} (the raw JSON still has them). */
export const isEmpty = (v: unknown) =>
	v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length)

/** A JSON object or array sent as a string (a CosmWasm execute msg, say), decoded; otherwise the value as it is. */
export function decoded(v: unknown): unknown {
	if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return v
	try {
		return JSON.parse(v)
	} catch {
		return v
	}
}

/** A field key as a label: 'from_address' → 'From address', '@type' → 'Type'. */
export function fieldLabel(key: string): string {
	const words = key.replace(/^@/, '').replace(/_/g, ' ')
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Every coin denom in a value, however deep: to look up the tokens before they're shown. */
export function coinDenoms(v: unknown, into = new Set<string>()): Set<string> {
	if (isCoin(v)) into.add(v.denom)
	else if (Array.isArray(v)) for (const item of v) coinDenoms(item, into)
	else if (v && typeof v === 'object') for (const item of Object.values(v)) coinDenoms(item, into)
	return into
}
