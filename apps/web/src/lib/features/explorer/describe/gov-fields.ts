// Readable rows for the fields of a plain chain object (a legacy proposal's content, a sub-proposal of a batch) whose
// shapes are too many to describe one by one: rates as percentages, unix times as dates, market ids as tickers, denoms
// as symbols, addresses named, coin lists as amounts, nested lists of objects as JSON. Empty and unset fields (null,
// '', [], false, 0, 'Unspecified') are left out: update proposals leave the fields they don't change unset.
import { tokenInfo } from './lookups'
import { address, asCoin, asCoins, code, coin, coins, fmtDec, link, market, row, text, value } from './parts'
import { base64Size, date, duration, json, pct, unixDate } from './staking-util'
import type { DetailRow, Part, Value } from './types'

const DECIMAL = /^-?\d+(\.\d+)?$/
const MARKET_ID = /^0x[0-9a-fA-F]{64}$/
// Accounts, contracts and validators: 20 bytes, so 38 characters after the prefix.
const BECH32 = /^inj(valoper)?1[02-9ac-hj-np-z]{38}$/
// Longer strings (descriptions, JSON) read better as a block.
const LONG_TEXT = 120
// A list of names longer than this ends with "and N more".
const MAX_LIST = 30

// Keys whose words don't read well as they are.
const LABELS: Record<string, string> = { msg: 'Message', wasm_byte_code: 'Code size', exchangeType: 'Exchange' }

/** 'min_price_tick_size' → 'Min price tick size'; 'HourlyFundingRateCap' → 'Hourly funding rate cap'; ids → IDs. */
export function fieldLabel(key: string): string {
	if (LABELS[key]) return LABELS[key]
	const words = key
		// The value reads as a duration ('7 days'): the unit in the key is noise.
		.replace(/_seconds$/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/_/g, ' ')
		.toLowerCase()
		.replace(/\bids\b/g, 'IDs')
		.replace(/\bid\b/g, 'ID')
		.replace(/\bibc\b/g, 'IBC')
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Nothing worth a row: unset, empty or zero, all the way down. */
export function isEmpty(v: unknown): boolean {
	if (v === null || v === undefined || v === false || v === 0 || v === '' || v === '0' || v === 'Unspecified') return true
	if (Array.isArray(v)) return v.every(isEmpty)
	if (typeof v === 'object') return Object.values(v).every(isEmpty)
	return false
}

/** A denom as its token's symbol, the denom on hover. */
async function denomPart(denom: string): Promise<Part> {
	const token = await tokenInfo(denom).catch(() => undefined)
	return value(token?.symbol || denom, { title: denom, mono: !token?.symbol })
}

const orNone = (p: Part | undefined): Part[] | undefined => (p ? [p] : undefined)

/** One string field's value as parts; the key says what it holds. */
async function stringParts(key: string, s: string): Promise<Part[] | undefined> {
	const k = key.toLowerCase()
	if (isEmpty(s)) return
	if (k === 'wasm_byte_code') return [value(base64Size(s))]
	if (BECH32.test(s)) return [address(s)]
	if (k.endsWith('market_id') || k.endsWith('market_ids')) return MARKET_ID.test(s) ? [market(s)] : [value(s, { mono: true })]
	if (k.endsWith('denom') || k.endsWith('denoms')) return [await denomPart(s)]
	if (/(rate|ratio|ratecap|rate_cap)$/.test(k) && DECIMAL.test(s)) return orNone(pct(s))
	if ((k.endsWith('timestamp') || k === 'expiry') && /^\d+$/.test(s)) return orNone(unixDate(s))
	if ((k.includes('duration') || k.endsWith('period') || k.endsWith('_time')) && /^\d+s?$/.test(s)) return [value(duration(s), { title: s })]
	if (k.endsWith('time') && /^\d{4}-\d\d-\d\dT/.test(s)) return orNone(date(s))
	if (DECIMAL.test(s)) return [value(fmtDec(s, 18), { title: s })]
	if (/^https?:\/\/\S+$/.test(s)) return [link(s, s.replace(/^https?:\/\//, '').replace(/\/$/, ''))]
	if (s.length > LONG_TEXT || s.includes('\n')) return [code(s)]
	return [value(s, { mono: !/\s/.test(s) && s.length > 24 })]
}

/** A field's value as parts; undefined when it's empty or a nested object (fieldRows flattens or prints those). */
async function fieldParts(key: string, v: unknown): Promise<Part[] | undefined> {
	if (isEmpty(v)) return
	if (typeof v === 'string') return stringParts(key, v)
	if (typeof v === 'number') return [value(fmtDec(String(v)))]
	if (v === true) return [value('Yes')]
	if (Array.isArray(v)) {
		const list = v.filter((x) => !isEmpty(x))
		const cs = asCoins(list)
		if (cs.length === list.length) return coins(cs)
		if (key === 'msg' || !list.every((x) => typeof x === 'string' || typeof x === 'number')) return [code(json(list))]
		const items = await Promise.all(list.slice(0, MAX_LIST).map((x) => stringParts(key, String(x))))
		const out: Part[] = items.flatMap((p, i) => [...(i > 0 ? [text(', ')] : []), ...(p ?? [])])
		if (list.length > MAX_LIST) out.push(text(` and ${list.length - MAX_LIST} more`))
		return out
	}
	const c = asCoin(v)
	if (c) return [coin(c)]
	// A contract message reads as the JSON it is.
	if (key === 'msg') return [code(json(v))]
}

/**
 * Rows for an object's fields, in their order. Nested objects are flattened one level (their fields become rows);
 * deeper ones print as JSON.
 */
export async function fieldRows(o: Value, skip: string[] = [], depth = 0): Promise<DetailRow[]> {
	const omit = new Set(['@type', 'title', 'description', ...skip])
	const entries = Object.entries(o).filter(([k, v]) => !omit.has(k) && !isEmpty(v))
	const groups = await Promise.all(
		entries.map(async ([k, v]): Promise<DetailRow[]> => {
			const parts = await fieldParts(k, v)
			if (parts) return [row(fieldLabel(k), parts)]
			if (depth === 0 && v && typeof v === 'object') return fieldRows(v as Value, [], 1)
			return [row(fieldLabel(k), code(json(v)))]
		}),
	)
	return groups.flat()
}
