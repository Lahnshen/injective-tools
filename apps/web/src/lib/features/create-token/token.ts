// Making a token with Injective's TokenFactory module, as plain data: what may be typed, what the token's denom is, and
// which messages one transaction holds for each choice. No sdk-ts here: create-msgs.ts turns a plan into its messages,
// so the page loads sdk-ts only when someone sends. Facts checked on the LCD on 2026-12-25.
import { toBase } from '$lib/format'
import { INJ_DENOM } from '$lib/injective/config'

/**
 * The admin nobody has the key to: an address of 20 zero bytes. Injective's own tokens with a fixed supply hand their
 * admin to it (SAI's authority_metadata answers it as admin). Once there, nobody can mint, burn or edit the token.
 */
export const NOBODY = 'inj1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqe2hm49'

/** The largest amount the chain takes: its integers are 256 bits. */
export const MAX_AMOUNT = 2n ** 256n - 1n
export const MAX_DECIMALS = 18
export const DEFAULT_DECIMALS = 6
export const MAX_NAME = 64
export const MAX_DESCRIPTION = 280
/** TokenFactory's own limit for the part after the creator. */
export const MAX_SUBDENOM = 44
const MAX_LOGO = 512

export const denomOf = (creator: string, subdenom: string) => `factory/${creator}/${subdenom}`

/** The creator and subdenom of a `factory/<creator>/<subdenom>` denom. */
export function partsOf(denom: string): { creator: string; subdenom: string } | undefined {
	const m = /^factory\/(inj1[0-9a-z]{38,58})\/(.+)$/.exec(denom)
	return m ? { creator: m[1], subdenom: m[2] } : undefined
}

// Each check returns what's wrong, in a few words for under the field, or '' when it's fine.

export function nameProblem(name: string): string {
	const n = name.trim()
	if (!n) return 'Give it a name'
	if (n.length > MAX_NAME) return `At most ${MAX_NAME} characters`
	return ''
}

export function symbolProblem(symbol: string): string {
	const s = symbol.trim()
	if (!s) return 'Give it a symbol'
	if (!/^[A-Za-z0-9]+$/.test(s)) return 'Letters and digits only'
	if (s.length < 2 || s.length > 12) return '2–12 letters or digits'
	return ''
}

export function subdenomProblem(subdenom: string, taken: readonly string[] = []): string {
	if (!subdenom) return 'Needed for its denom'
	if (subdenom.length > MAX_SUBDENOM) return `At most ${MAX_SUBDENOM} characters`
	if (!/^[A-Za-z0-9._-]+$/.test(subdenom)) return 'Letters, digits, . _ - only'
	if (taken.includes(subdenom)) return 'You already made a token with this'
	return ''
}

/** The subdenom made from a symbol: what a typed symbol gives when nobody chose one. */
export const subdenomFrom = (symbol: string) => symbol.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, MAX_SUBDENOM)

/** A logo is optional; when there is one it is an https link, so wallets show it on every page. */
export function logoProblem(logo: string): string {
	const l = logo.trim()
	if (!l) return ''
	if (l.length > MAX_LOGO) return 'This link is too long'
	let url: URL
	try {
		url = new URL(l)
	} catch {
		return 'Not a link'
	}
	if (url.protocol !== 'https:') return 'Use an https:// link'
	return ''
}

export const descriptionProblem = (text: string) => (text.trim().length > MAX_DESCRIPTION ? `At most ${MAX_DESCRIPTION} characters` : '')

export function decimalsProblem(decimals: number): string {
	return Number.isInteger(decimals) && decimals >= 0 && decimals <= MAX_DECIMALS ? '' : `0–${MAX_DECIMALS}`
}

/** A supply typed in whole tokens ("1,000,000,000" or "1.5") to base units; a reason when it can't be made. */
export function supplyToBase(text: string, decimals: number): bigint | string {
	const t = text.trim()
	if (!t) return 'How many to make'
	const base = toBase(t, decimals)
	if (base === undefined) return 'Not a number'
	if (base === 0n) return 'More than 0'
	if (base > MAX_AMOUNT) return 'Too many for the chain'
	return base
}

/** An amount typed for Mint or Burn: like a supply, and not past `max` when there is one. */
export function amountToBase(text: string, decimals: number, max?: bigint): bigint | string {
	const base = supplyToBase(text, decimals)
	if (typeof base === 'string') return base === 'How many to make' ? 'Enter an amount' : base
	if (max !== undefined && base > max) return 'More than you have'
	return base
}

/**
 * Digits grouped by thousands while typing: "1000000" → "1,000,000", "1234.5" → "1,234.5". Anything that isn't digits
 * with one point is left as it is, for the check to name.
 */
export function grouped(text: string): string {
	const plain = text.replace(/,/g, '')
	const m = /^(\d*)(\.\d*)?$/.exec(plain)
	if (!m) return text
	const whole = m[1].replace(/^0+(?=\d)/, '')
	return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (m[2] ?? '')
}

/** Where the caret goes in `after` so that as many digits stand before it as stood before it in `before`. */
export function caretAfterGrouping(after: string, digitsBefore: number): number {
	if (digitsBefore <= 0) return 0
	let seen = 0
	for (let i = 0; i < after.length; i++) {
		if (after[i] !== ',') seen++
		if (seen === digitsBefore) return i + 1
	}
	return after.length
}

/** The creation fee as the params give it (`denom_creation_fee`), by denom. INJ is what it is today, but read it. */
export function creationFee(params: { denom_creation_fee?: { denom: string; amount: string }[] }): { denom: string; amount: bigint }[] {
	return (params.denom_creation_fee ?? []).filter((c) => /^\d+$/.test(c.amount) && c.amount !== '0').map((c) => ({ denom: c.denom, amount: BigInt(c.amount) }))
}

/** The INJ part of the creation fee. */
export const injFee = (fee: { denom: string; amount: bigint }[]) => fee.filter((c) => c.denom === INJ_DENOM).reduce((sum, c) => sum + c.amount, 0n)

// A denom unit's name must be a valid Cosmos denom: a letter, then 2–127 of letters, digits and / : . _ -.
const VALID_DENOM = /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/

/** What a token is, as its bank metadata says it. */
export type Details = { name: string; symbol: string; logo: string; description: string; decimals: number }

/** Bank metadata in the shape sdk-ts's MsgSetDenomMetadata takes. */
export type Metadata = {
	description: string
	denomUnits: { denom: string; exponent: number; aliases: string[] }[]
	base: string
	display: string
	name: string
	symbol: string
	uri: string
	uriHash: string
	decimals: number
}

/**
 * The metadata wallets and Helix read, filled the way tokens on Injective have it: the base unit is the denom itself
 * (exponent 0), the display unit is named after the symbol (or the subdenom) with the decimals as its exponent, `uri` is
 * the logo. The chain wants exponents rising from 0 and unit names that are valid denoms: with 0 decimals, or when
 * neither name would do, the base unit is the only one.
 */
export function metadataOf(denom: string, d: Details): Metadata {
	const subdenom = partsOf(denom)?.subdenom ?? ''
	const symbol = d.symbol.trim()
	const display = d.decimals > 0 ? [symbol, subdenom].find((n) => VALID_DENOM.test(n) && n !== denom) : undefined
	return {
		description: d.description.trim(),
		denomUnits: [{ denom, exponent: 0, aliases: [] }, ...(display ? [{ denom: display, exponent: d.decimals, aliases: [] }] : [])],
		base: denom,
		display: display ?? denom,
		name: d.name.trim(),
		symbol,
		uri: d.logo.trim(),
		uriHash: '',
		decimals: d.decimals,
	}
}

/** One message of a plan, in the shape of its sdk-ts class's params. */
export type Step =
	| { type: 'create'; params: { sender: string; subdenom: string; name: string; symbol: string; decimals: number; allowAdminBurn: boolean } }
	| { type: 'metadata'; params: { sender: string; metadata: Metadata } }
	| { type: 'mint'; params: { sender: string; amount: { denom: string; amount: string } } }
	| { type: 'burn'; params: { sender: string; amount: { denom: string; amount: string } } }
	| { type: 'admin'; params: { sender: string; denom: string; newAdmin: string } }

type NewToken = Details & {
	creator: string
	subdenom: string
	/** In base units. */
	supply: bigint
	/** false: the admin goes to NOBODY in the same transaction, and the supply is fixed for good. */
	keepControl: boolean
	/** Whether the admin may burn tokens from any account. Only with keepControl. */
	adminBurn: boolean
}

/**
 * The messages that make a token, in one transaction and in this order: create the denom, give it its metadata, mint the
 * supply to the creator, and, when nobody is to control it, hand the admin to NOBODY last (it must still be the creator's
 * for the steps before).
 */
export function createPlan(t: NewToken): Step[] {
	const sender = t.creator
	const denom = denomOf(t.creator, t.subdenom)
	const steps: Step[] = [
		{
			type: 'create',
			params: { sender, subdenom: t.subdenom, name: t.name.trim(), symbol: t.symbol.trim(), decimals: t.decimals, allowAdminBurn: t.keepControl && t.adminBurn },
		},
		{ type: 'metadata', params: { sender, metadata: metadataOf(denom, t) } },
		{ type: 'mint', params: { sender, amount: { denom, amount: t.supply.toString() } } },
	]
	if (!t.keepControl) steps.push({ type: 'admin', params: { sender, denom, newAdmin: NOBODY } })
	return steps
}

export const mintPlan = (admin: string, denom: string, amount: bigint): Step[] => [{ type: 'mint', params: { sender: admin, amount: { denom, amount: amount.toString() } } }]

/** Burns from the admin's own balance. */
export const burnPlan = (admin: string, denom: string, amount: bigint): Step[] => [{ type: 'burn', params: { sender: admin, amount: { denom, amount: amount.toString() } } }]

/** New details for a token that exists: its units and decimals stay as they are, since balances are counted in them. */
export const editPlan = (admin: string, denom: string, d: Details): Step[] => [{ type: 'metadata', params: { sender: admin, metadata: metadataOf(denom, d) } }]

export const handOverPlan = (admin: string, denom: string, to: string): Step[] => [{ type: 'admin', params: { sender: admin, denom, newAdmin: to } }]

export const giveUpPlan = (admin: string, denom: string): Step[] => handOverPlan(admin, denom, NOBODY)

/** Who controls a token, for the person looking: themselves, nobody, or another address. */
export function controllerOf(admin: string | undefined, me: string | undefined): 'you' | 'nobody' | 'other' {
	if (!admin || admin === NOBODY) return 'nobody'
	return admin === me ? 'you' : 'other'
}
