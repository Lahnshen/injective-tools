// Builders for the parts of a Description (types.ts), and the small parsers describers share: coin strings, decimals,
// message fields. Pure and synchronous.
import { fmtDayTime, fmtExactTime } from '$lib/dates'
import type { Coin } from '../api'
import type { Description, DetailRow, Group, Part, Tone, Value } from './types'

export const text = (s: string): Part => ({ kind: 'text', text: s })
/** Words that add to what's before them, muted: 'with a grant'. */
export const note = (s: string): Part => ({ kind: 'text', text: s, muted: true })
export const value = (s: string, opts: { unit?: string; mono?: boolean; title?: string; tone?: 'long' | 'short'; warn?: boolean } = {}): Part => ({ kind: 'value', text: s, ...opts })
/** A token amount in base units ('1500000' of a 6-decimal token reads 1.5). */
export const amount = (denom: string, base: string | bigint): Part => ({ kind: 'amount', denom, amount: String(base) })
/** A token amount already in whole tokens ('1.5'): exchange v2 quantities, human prices × quantities. */
export const humanAmount = (denom: string, whole: string): Part => ({ kind: 'amount', denom, amount: whole, human: true })
/** The same as a price or a total: nothing of it moves, so it has no logo. */
export const price = (p: Part): Part => (p.kind === 'amount' ? { ...p, price: true } : p)
export const coin = (c: Coin): Part => amount(c.denom, c.amount)
export const address = (a: string): Part => ({ kind: 'address', address: a })
export const subaccount = (id: string): Part => ({ kind: 'subaccount', id })
export const market = (id: string): Part => ({ kind: 'market', id })
export const id = (s: string, opts: { title?: string } = {}): Part => ({ kind: 'id', text: s, ...opts })
export const tx = (hash: string): Part => ({ kind: 'tx', hash })
export const link = (href: string, s: string, opts: { title?: string; warn?: boolean } = {}): Part => ({ kind: 'link', href, text: s, ...opts })
export const badge = (s: string, tone?: Tone): Part => ({ kind: 'badge', text: s, tone })
export const code = (s: string): Part => ({ kind: 'code', text: s })
/** A moment (ms): 'Dec 24, 19:37', in full on hover. */
export const time = (ms: number): Part => value(fmtDayTime(ms), { title: fmtExactTime(ms) })

/** Coins joined for a sentence: '1 INJ', '1 INJ and 2 USDT', '1 INJ, 2 USDT and 3 ATOM'. */
export function coins(list: Coin[]): Part[] {
	const out: Part[] = []
	list.forEach((c, i) => {
		if (i > 0) out.push(text(i === list.length - 1 ? ' and ' : ', '))
		out.push(coin(c))
	})
	return out
}

/** What a row or a list of rows accepts besides parts: falsy values are dropped, so `str(v, 'x') && address(…)` works. */
type Maybe<T> = T | undefined | null | false | '' | 0

/** A detail row; empty parts (undefined, null, false, '') are dropped. */
export const row = (label: string, ...parts: Maybe<Part | Part[]>[]): DetailRow => ({
	label,
	value: parts.flatMap((p) => (p ? (Array.isArray(p) ? p : [p]) : [])),
})

/** Rows with no value are left out, so a describer can list optional rows unconditionally. */
export const rows = (...list: Maybe<DetailRow>[]): DetailRow[] => list.filter((r): r is DetailRow => !!r && r.value.length > 0)

/** Who is paid what, a row each: a multi-send's outputs, a proposal's payments. */
export const payments = (label: string, list: { to: string; coins: Coin[] }[]): Group => ({
	table: { columns: [{ label: 'To' }, { label: 'Amount', end: true }], sections: [{ label, rows: list.map((p) => [[address(p.to)], coins(p.coins)]) }] },
})

/** One of a proposal's messages, without its own 'Title' row when that's the proposal's title, which stands above it. */
export function untitled(d: Description, proposalTitle: string): Description {
	const same = (r: DetailRow) => r.label === 'Title' && r.value.length === 1 && r.value[0].kind === 'value' && r.value[0].text.trim() === proposalTitle.trim()
	return d.rows?.some(same) ? { ...d, rows: d.rows.filter((r) => !same(r)) } : d
}

/** A Cosmos coin string ('100inj,5peggy0x…', '1000factory/inj1…/x', '1000 peggy0x…, 5 inj') as coins. Bad pieces are skipped. */
export function parseCoins(s: unknown): Coin[] {
	if (typeof s !== 'string') return []
	return s
		.split(',')
		.map((piece) => /^\s*(\d+(?:\.\d+)?)\s*([a-zA-Z][\w/:.\-]*)\s*$/.exec(piece))
		.filter((m): m is RegExpExecArray => !!m)
		.map((m) => ({ amount: m[1], denom: m[2] }))
}

/** A field that should be a { denom, amount } coin; undefined otherwise. */
export function asCoin(v: unknown): Coin | undefined {
	if (!v || typeof v !== 'object') return
	const o = v as Record<string, unknown>
	return typeof o.denom === 'string' && typeof o.amount === 'string' ? { denom: o.denom, amount: o.amount } : undefined
}

/** A field that should be a list of coins (or a coin string); [] otherwise. */
export function asCoins(v: unknown): Coin[] {
	if (typeof v === 'string') return parseCoins(v)
	return Array.isArray(v) ? v.map(asCoin).filter((c): c is Coin => !!c) : []
}

/** A string field, or '' when it is missing or not a string. */
export const str = (v: Value | undefined, key: string): string => (v && typeof v[key] === 'string' ? (v[key] as string) : '')

/** An object field, or undefined. */
export const obj = (v: Value | undefined, key: string): Value | undefined => {
	const o = v?.[key]
	return o && typeof o === 'object' && !Array.isArray(o) ? (o as Value) : undefined
}

/** A list field, or []. */
export const list = (v: Value | undefined, key: string): unknown[] => (Array.isArray(v?.[key]) ? (v![key] as unknown[]) : [])

/**
 * A decimal string for reading: trailing zeros trimmed, thousands grouped, at most `max` fraction digits (rounded
 * down). '5000.000000000000000000' → '5,000'; '0.020000' → '0.02'. Exact: no float on the way.
 */
export function fmtDec(s: string, max = 8): string {
	const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s.trim())
	if (!m) return s
	const [, sign, int = '', frac = ''] = m
	const whole = (int.replace(/^0+(?=\d)/, '') || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
	const f = frac.slice(0, max).replace(/0+$/, '')
	return `${sign}${whole}${f ? `.${f}` : ''}`
}

/** A decimal string shifted by `places` (positive: ×10^places), exact. '0.000000000028' shifted 12 → '0.028'. */
export function shiftDec(s: string, places: number): string {
	const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s.trim())
	if (!m) return s
	const [, sign, int = '', frac = ''] = m
	let digits = (int || '0') + frac
	let point = (int || '0').length + places
	if (point < 0) {
		digits = '0'.repeat(-point) + digits
		point = 0
	}
	if (point > digits.length) digits = digits + '0'.repeat(point - digits.length)
	const head = digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0'
	const tail = digits.slice(point).replace(/0+$/, '')
	return `${sign}${head}${tail ? `.${tail}` : ''}`
}

/** 'MsgCreateSpotLimitOrder' → 'Create spot limit order'. */
export function humanizeName(name: string): string {
	const words = name
		.replace(/^Msg/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.split(' ')
		.map((word, _, all) => (all.length > 1 && /^[A-Z]{2,}\d*$/.test(word) ? word : word.toLowerCase()))
		.join(' ')
	return words.charAt(0).toUpperCase() + words.slice(1)
}
