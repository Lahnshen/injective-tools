// Numbers and lists as people write them: "0.05%", "25x", "50,000 INJ (about $263,000)", "21 days", "A, B and 3 more".
// Chain decimals are strings ("0.000500000000000000"); they're shifted and trimmed as text, so nothing is lost on the
// way, and turned into a JS number only to round for display.
import { fmtDay, fmtDayTime } from '$lib/dates'
import { short, toHuman } from '$lib/format'
import type { ProposalStatus } from '../types'

/** Base units (an integer string) as a human decimal string. */
export const toHumanAmount = (raw: string, decimals: number) => (/^-?\d+$/.test(raw.trim()) ? toHuman(raw.trim(), decimals) : '0')

const DECIMAL = /^-?\d+(\.\d+)?$/

/** Whether a string is a plain decimal ("0.05", "-3", "100.000"). */
export const isDecimal = (s: unknown): s is string => typeof s === 'string' && DECIMAL.test(s.trim())

/** "0.050000" → "0.05", "100.000" → "100", "-0.0" → "0". */
export function trimDec(s: string): string {
	let t = s.trim()
	if (t.includes('.')) t = t.replace(/0+$/, '').replace(/\.$/, '')
	t = t.replace(/^(-?)0+(?=\d)/, '$1')
	return t === '-0' ? '0' : t
}

/** A decimal string times 10^n, as a decimal string: shiftDec("0.0005", 2) → "0.05". */
export function shiftDec(s: string, n: number): string {
	const t = s.trim()
	const negative = t.startsWith('-')
	const [whole = '0', frac = ''] = t.replace(/^-/, '').split('.')
	let digits = whole + frac
	let point = whole.length + n
	if (point < 0) {
		digits = '0'.repeat(-point) + digits
		point = 0
	}
	if (point > digits.length) digits += '0'.repeat(point - digits.length)
	const out = trimDec(`${digits.slice(0, point) || '0'}.${digits.slice(point) || '0'}`)
	return negative && out !== '0' ? `-${out}` : out
}

/** Two decimal strings equal as numbers ("0.05" and "0.050000000000000000"). */
export const sameDec = (a: string, b: string) => trimDec(a) === trimDec(b)

/** Groups the whole part of a decimal string: "1234567.25" → "1,234,567.25". */
export function group(s: string): string {
	const [whole, frac] = trimDec(s).split('.')
	const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
	return frac ? `${grouped}.${frac}` : grouped
}

/**
 * A number for reading: grouped, at most `digits` significant digits after the point for small values and 2 decimals for
 * large ones ("1,234.57", "0.00012"). Exact decimals stay exact when they're short ("0.000001").
 */
export function num(s: string | number, digits = 4): string {
	const text = typeof s === 'number' ? String(s) : s
	if (isDecimal(text) && trimDec(text).replace(/^-/, '').replace('.', '').replace(/^0+/, '').length <= 8) return group(text)
	const n = Number(text)
	if (!Number.isFinite(n)) return text
	const abs = Math.abs(n)
	if (abs >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: abs >= 1000 ? 0 : 2 })
	return n.toLocaleString('en-US', { maximumSignificantDigits: digits })
}

/** A fraction as a percentage, trimmed: "0.0005" → "0.05%", "0.5" → "50%", "-0.0001" → "-0.01%". */
export function pct(fraction: string | number): string {
	const s = typeof fraction === 'number' ? String(fraction) : fraction
	if (!isDecimal(s)) return s
	const p = shiftDec(s, 2)
	// Long tails ("33.3333") read better cut to a few digits.
	const [, frac = ''] = p.split('.')
	return `${frac.length > 4 ? num(Number(p), 3) : group(p)}%`
}

/** Most leverage a margin allows: 1 / initial margin ratio, "25x", "10.5x"; undefined for 0 or junk. */
export function leverage(initialMargin: string): string | undefined {
	const m = Number(initialMargin)
	if (!Number.isFinite(m) || m <= 0) return
	const x = 1 / m
	// 0.033333 is meant as 30x: round to one decimal, and drop it when it's (nearly) whole.
	const rounded = Math.abs(x - Math.round(x)) < 0.05 ? Math.round(x) : Math.round(x * 10) / 10
	return `${rounded.toLocaleString('en-US')}x`
}

/** Dollars, rounded as people say them: "$263,000", "$1.2 million", "$45", "$0.12". */
export function usd(value: number): string {
	if (!Number.isFinite(value)) return ''
	const abs = Math.abs(value)
	if (abs >= 1e9) return `$${round3(value / 1e9)} billion`
	if (abs >= 1e6) return `$${round3(value / 1e6)} million`
	if (abs >= 1000) return `$${Number(value.toPrecision(3)).toLocaleString('en-US')}`
	if (abs >= 1) return `$${Math.round(value).toLocaleString('en-US')}`
	return `$${value.toLocaleString('en-US', { maximumSignificantDigits: 2 })}`
}
const round3 = (n: number) => Number(n.toPrecision(3)).toLocaleString('en-US')

/** An amount of a token: "50,000 INJ"; huge ones in words ("12.5 million INJ"). `human` is a decimal string. */
export function amount(human: string, symbol: string): string {
	const n = Number(human)
	const shown = Math.abs(n) >= 1e6 ? `${round3(n / 1e6)} million` : num(human)
	return `${shown} ${symbol}`.trim()
}

/** "50,000 INJ (about $263,000)": the worth only when the price is known. */
export function money(human: string, symbol: string, price?: number): string {
	const worth = price !== undefined && Number(human) > 0 ? usd(Number(human) * price) : ''
	return worth ? `${amount(human, symbol)} (about ${worth})` : amount(human, symbol)
}

const UNITS: [number, string][] = [
	[86_400, 'day'],
	[3600, 'hour'],
	[60, 'minute'],
	[1, 'second'],
]

/** A length of time from seconds: "21 days", "1 hour", "90 minutes", "about 2 hours". */
export function duration(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) return String(seconds)
	if (seconds === 0) return '0 seconds'
	const exact = UNITS.find(([size]) => seconds % size === 0 && seconds / size >= 1)
	if (exact && seconds / exact[0] < 1000) return plural(seconds / exact[0], exact[1])
	const [size, unit] = UNITS.find(([size]) => seconds >= size) ?? UNITS[3]
	return `about ${plural(Math.round(seconds / size), unit)}`
}

/** "1 market", "3 markets"; `many` for irregular plurals. */
export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** "A", "A and B", "A, B and C", "A, B, C and 4 more". */
export function list(items: string[], max = 4): string {
	const shown = items.length > max ? [...items.slice(0, max - 1), `${items.length - max + 1} more`] : items
	if (shown.length <= 1) return shown[0] ?? ''
	return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
}

/** A day and time: "Dec 28, 14:00" (the year when it isn't this one). */
export const when = (ms: number, now?: number) => fmtDayTime(ms, now)

/** A day: "Dec 28". */
export const day = (ms: number, now?: number) => fmtDay(ms, now)

// Marks that turn text around or hide it: a name with them can make what follows read backwards.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g

/**
 * Text someone else wrote (a title, a label, a token name), made safe to put in a sentence: no control or direction
 * marks, one line, at most `max` characters. It's shown as text, never as HTML.
 */
export function clean(text: unknown, max = 60): string {
	const s = (typeof text === 'string' ? text : '').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim()
	return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

/** An address cut short: inj1ab…wxyz. */
export const addr = (address: string) => short(address, 8, 4)

/** Upper-cases the first letter. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Lower-cases the first letter unless the word is an acronym or a name with capitals inside ("INJ", "BTC"). */
// Names stay capitalized mid-sentence.
const NAMES = /^(Pyth|Band|Stork|Injective|Ethereum|Chainlink|Peggy|Wasm|Helix)\b/
export const uncap = (s: string) => (/^[A-Z][a-z]/.test(s) && !NAMES.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

// --- Tense --------------------------------------------------------------------------------------------------------------------

/** Where the proposal stands, for the tense of its sentences. */
export type Stage = 'open' | 'passed' | 'rejected' | 'failed'

export const stageOf = (status: ProposalStatus): Stage =>
	status === 'passed' ? 'passed' : status === 'failed' ? 'failed' : status === 'rejected' ? 'rejected' : 'open'

/**
 * A verb in the proposal's tense: "Opens" while it's open, "Opened" once passed, "Would have opened" when it was rejected
 * or failed to run. `base` is the bare verb ("open").
 */
export function verb(stage: Stage, present: string, past: string, base: string): string {
	if (stage === 'open') return present
	if (stage === 'passed') return past
	return `Would have ${base}`
}
