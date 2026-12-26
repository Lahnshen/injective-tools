// Helpers the exchange (non-order) describers share: typed-event readers, received coins, number units per message
// version, and small formatters for rates, dates and enum names.
import type { Coin, ExplorerEvent } from '../api'
import { amount, fmtDec, humanAmount, list, parseCoins, row, shiftDec, str, text, time, value } from './parts'
import type { Part, Value } from './types'

export { row }

// --- Events ------------------------------------------------------------------------------------------------------------

/** An event attribute's raw value. */
export const attr = (ev: ExplorerEvent | undefined, key: string): string | undefined => ev?.attributes?.find((a) => a.key === key)?.value

/** An event attribute as JSON (typed events encode every value as JSON: strings come quoted); the raw string otherwise. */
export function jsonAttr(ev: ExplorerEvent | undefined, key: string): unknown {
	const raw = attr(ev, key)
	if (raw === undefined) return
	try {
		return JSON.parse(raw)
	} catch {
		return raw
	}
}

/** An attribute that should be a JSON object. */
export function objAttr(ev: ExplorerEvent | undefined, key: string): Value | undefined {
	const v = jsonAttr(ev, key)
	return v && typeof v === 'object' && !Array.isArray(v) ? (v as Value) : undefined
}

/** An attribute that should be a string (JSON-quoted or plain). */
export function strAttr(ev: ExplorerEvent | undefined, key: string): string {
	const v = jsonAttr(ev, key)
	return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
}

/**
 * An exchange event by name, v2 first: since the v2 upgrade the chain emits both, the v2 one in whole tokens. Older
 * transactions only have the v1beta1 one, in chain units (`human: false`).
 */
export function exchangeEvents(events: ExplorerEvent[], name: string): { ev: ExplorerEvent; human: boolean }[] {
	const v2 = events.filter((e) => e.type === `injective.exchange.v2.${name}`)
	if (v2.length) return v2.map((ev) => ({ ev, human: true }))
	return events.filter((e) => e.type === `injective.exchange.v1beta1.${name}`).map((ev) => ({ ev, human: false }))
}

/** Coins added up per denom, in first-seen order. */
export function sumCoins(list: Coin[]): Coin[] {
	const totals = new Map<string, bigint>()
	for (const c of list) {
		const int = /^\d+/.exec(c.amount)?.[0]
		if (int) totals.set(c.denom, (totals.get(c.denom) ?? 0n) + BigInt(int))
	}
	return [...totals].filter(([, n]) => n > 0n).map(([denom, n]) => ({ denom, amount: String(n) }))
}

/** What `account` received from others in these events (bank transfers), added up per denom. */
export function received(events: ExplorerEvent[], account: string): Coin[] {
	const coins = events
		.filter((e) => e.type === 'transfer' && attr(e, 'recipient') === account && attr(e, 'sender') !== account)
		.flatMap((e) => parseCoins(attr(e, 'amount')))
	return sumCoins(coins)
}

/** A coin string, spaces or not ('1000 peggy0x…, 5 inj'), as coins. */
export const fundsOf = (s: unknown): Coin[] => parseCoins(s)

// --- Numbers ---------------------------------------------------------------------------------------------------------

/** A decimal that is set: not null, not empty. Zero counts as set (a fee rate can be set to 0). */
export const isSet = (v: Value | undefined, key: string): boolean => typeof v?.[key] === 'string' && (v[key] as string).trim() !== ''

/** A decimal that is set and not zero ('0.000000000000000000' means "unchanged" in admin market updates). */
export const nonZero = (v: Value | undefined, key: string): boolean => isSet(v, key) && /[1-9]/.test(str(v, key))

/** A plain number (a tick size, a quantity of contracts): every digit up to `max` decimals, the exact value on hover. */
export const num = (s: string, max = 18): Part => value(fmtDec(s, max), { title: s })

/** A rate as a percentage: '0.0005' → '0.05%'. */
export const pct = (fraction: string): Part => value(`${fmtDec(shiftDec(fraction, 2), 6)}%`, { title: fraction })

/** A quote-token figure (a notional, a margin): whole tokens in v2 messages, base units in v1beta1 ones. */
export const quoteAmount = (denom: string, x: string, human: boolean): Part => (human ? humanAmount(denom, x) : amount(denom, x))

/**
 * How a message writes prices and quantities, as powers of ten to whole tokens. v2 messages use whole tokens. v1beta1
 * use chain units: a spot price is quote base units per base base unit, a spot quantity base units; a derivative price
 * quote base units per contract (quantities are contracts); a binary option's price is scaled by its oracle scale factor.
 */
export type Units = { human: boolean; price: number; quantity: number }
export const HUMAN: Units = { human: true, price: 0, quantity: 0 }
export const spotUnits = (human: boolean, baseDecimals: number, quoteDecimals: number): Units =>
	human ? HUMAN : { human, price: baseDecimals - quoteDecimals, quantity: -baseDecimals }
export const derivativeUnits = (human: boolean, quoteDecimals: number): Units => (human ? HUMAN : { human, price: -quoteDecimals, quantity: 0 })

/** A price or quantity in whole tokens. */
export const humanPrice = (u: Units, x: string) => shiftDec(x, u.price)
export const humanQuantity = (u: Units, x: string) => shiftDec(x, u.quantity)

// --- Words -----------------------------------------------------------------------------------------------------------

/** Unix seconds (string or number) as a date. Undefined for 0 or garbage ("unchanged"). */
export function date(seconds: unknown): Part | undefined {
	const s = typeof seconds === 'number' ? seconds : typeof seconds === 'string' && /^\d+$/.test(seconds) ? Number(seconds) : 0
	return s > 0 ? time(s * 1000) : undefined
}

/** A protobuf enum name in words: 'RISK_MODE_CROSS' → 'Cross' (prefix dropped), 'FixedBaseAndQuote' → 'Fixed base and quote'. */
export function enumWords(name: string, prefix = ''): string {
	const bare = prefix && name.startsWith(prefix) ? name.slice(prefix.length) : name
	const words = bare.includes('_') ? bare.toLowerCase().replace(/_/g, ' ') : bare.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Unset enum values: 'Unspecified', 'NoUpdate', '…_UNSPECIFIED'. */
export const unsetEnum = (s: string) => !s || /unspecified|^noupdate$/i.test(s)

/** A list field's strings. */
export const strs = (v: Value | undefined, key: string): string[] => list(v, key).filter((x): x is string => typeof x === 'string')

/** A list field's objects. */
export const objs = (v: Value | undefined, key: string): Value[] => list(v, key).filter((x): x is Value => !!x && typeof x === 'object' && !Array.isArray(x))

/** Parts joined for a sentence: a, b and c. */
export function joined(items: Part[][], last = ' and '): Part[] {
	return items.flatMap((parts, i) => (i === 0 ? parts : [text(i === items.length - 1 ? last : ', '), ...parts]))
}

/** '1 position', '3 positions'. */
export const count = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`

/** A base64 string's bytes; undefined when it isn't base64. */
export function base64Bytes(s: string): Uint8Array | undefined {
	try {
		return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
	} catch {
		return undefined
	}
}

/** Base64 bytes as 0x… hex (typed events write subaccount ids in base64). */
export function base64Hex(s: string): string {
	const bytes = base64Bytes(s)
	return bytes ? `0x${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}` : s
}

/** Base64 bytes as UTF-8 text, when they are printable text; undefined otherwise. */
export function base64Text(s: string): string | undefined {
	const bytes = base64Bytes(s)
	if (!bytes) return
	try {
		const t = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
		return /^[\P{C}\n\r\t]*$/u.test(t) ? t : undefined
	} catch {
		return undefined
	}
}

/** A JSON value pretty-printed for a code row. */
export const pretty = (v: unknown) => JSON.stringify(v, null, 2)
