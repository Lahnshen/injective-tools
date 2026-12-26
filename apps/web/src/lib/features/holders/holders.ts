// Token holders: what the page works out from a list of (address, amount) pairs. Amounts are base units (bigint) all the
// way; a share becomes a number only to be shown, worked out with integers first so it never drifts.
import { toHuman } from '../../format'

export type Holder = { address: string; amount: bigint }
/** A holder in the list sorted biggest first; `rank` is its place there, from 1. */
export type Ranked = Holder & { rank: number }
/** What a holder is, where it's known: a contract, a module account (or an IBC escrow), an address nobody can spend from. */
export type Kind = 'contract' | 'module' | 'burned'

/** Holders read at most: past this the page would get slow and the list too long to use. */
export const MAX_HOLDERS = 60_000

// --- CW20 balances, from the contract's state ----------------------------------------------------------------------------

/** A CW20 keeps each balance under the key 00 07 "balance" + the address (cw-storage-plus's length-prefixed namespace). */
const BALANCE_NAMESPACE = '000762616c616e6365'
/** Where reading the contract's state starts: the first key of that namespace (base64, as `pagination.key`). */
export const CW20_BALANCES_START = 'AAdiYWxhbmNl'

/** The CW20 isn't one whose balances can be read from its state like this. */
export class Unreadable extends Error {
	constructor() {
		super('This token keeps its holders in a way we can’t read.')
	}
}

/**
 * The holders in one page of a CW20's state (`models` as the LCD gives them: hex key, base64 JSON value), and whether
 * the page went past the balances (the read is then over). Zero balances are left out. Throws Unreadable when a key in
 * the namespace isn't an address or its value isn't an amount.
 */
export function cw20Holders(models: { key: string; value: string }[]): { holders: Holder[]; past: boolean } {
	const holders: Holder[] = []
	for (const { key, value } of models) {
		const hex = key.toLowerCase()
		if (!hex.startsWith(BALANCE_NAMESPACE)) return { holders, past: true }
		const address = hexText(hex.slice(BALANCE_NAMESPACE.length))
		let amount: unknown
		try {
			amount = JSON.parse(atob(value))
		} catch {
			throw new Unreadable()
		}
		if (!/^inj1[02-9ac-hj-np-z]{38}([02-9ac-hj-np-z]{20})?$/.test(address) || typeof amount !== 'string' || !/^\d+$/.test(amount)) throw new Unreadable()
		if (amount !== '0') holders.push({ address, amount: BigInt(amount) })
	}
	return { holders, past: false }
}

const hexText = (hex: string) => String.fromCharCode(...(hex.match(/../g) ?? []).map((b) => parseInt(b, 16)))

// --- Sums, shares, the spread --------------------------------------------------------------------------------------------

/** Biggest first; equal amounts by address, so the order is the same every time. Ranks from 1. */
export function rank(holders: Holder[]): Ranked[] {
	const sorted = holders.slice().sort((a, b) => (a.amount === b.amount ? (a.address < b.address ? -1 : 1) : a.amount > b.amount ? -1 : 1))
	return sorted.map((h, i) => ({ ...h, rank: i + 1 }))
}

export const sum = (holders: readonly { amount: bigint }[]) => holders.reduce((total, h) => total + h.amount, 0n)

const SHARE_SCALE = 10n ** 12n

/** `part` of `whole` as a fraction (0.25), worked out in integers to 12 places; 0 when the whole is 0. */
export const shareOf = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * SHARE_SCALE) / whole) / Number(SHARE_SCALE) : 0)

/** `part` of `whole` in percent, exact to `digits` places, cut off: "12.345678". For a file, where every digit counts. */
export function percentText(part: bigint, whole: bigint, digits = 6): string {
	if (whole <= 0n) return '0'
	const scaled = (part * 100n * 10n ** BigInt(digits)) / whole
	return toHuman(scaled, digits)
}

/** The middle amount of a list sorted either way; of two in the middle, their mean (rounded down). 0 for none. */
export function median(sorted: readonly { amount: bigint }[]): bigint {
	const n = sorted.length
	if (!n) return 0n
	const mid = Math.floor(n / 2)
	return n % 2 ? sorted[mid].amount : (sorted[mid - 1].amount + sorted[mid].amount) / 2n
}

/** What the first `n` of a sorted list hold together. */
export const topSum = (sorted: readonly { amount: bigint }[], n: number) => sum(sorted.slice(0, n))

/** The parts of the spread: the top holder, the next 9, the next 40, the next 150, and everyone else. */
const BANDS = [
	{ id: 'top1', label: 'Top 1', end: 1 },
	{ id: 'top10', label: '2–10', end: 10 },
	{ id: 'top50', label: '11–50', end: 50 },
	{ id: 'top200', label: '51–200', end: 200 },
	{ id: 'rest', label: 'The rest', end: Infinity },
]

/** What each band of a sorted list holds. Bands nobody is in are left out. */
export function bands(sorted: readonly { amount: bigint }[]): { id: string; label: string; amount: bigint }[] {
	let start = 0
	return BANDS.flatMap((band) => {
		const part = sorted.slice(start, band.end)
		start = band.end
		return part.length ? [{ id: band.id, label: band.label, amount: sum(part) }] : []
	})
}

/**
 * How many hold at least 1 % of `whole`, at least 0.1 %, and less than `dust` (base units: what's worth under a dollar,
 * or a millionth of the supply when there's no price).
 */
export function tiers(holders: readonly { amount: bigint }[], whole: bigint, dust: bigint): { percent: number; tenth: number; dust: number } {
	const counts = { percent: 0, tenth: 0, dust: 0 }
	for (const { amount } of holders) {
		if (amount * 100n >= whole) counts.percent++
		if (amount * 1000n >= whole) counts.tenth++
		if (amount < dust) counts.dust++
	}
	return counts
}

/** Base units worth less than a dollar at `price` (USD per whole token), or a millionth of `whole` without a price. */
export function dustLine(price: number | undefined, decimals: number, whole: bigint): bigint {
	if (!price || !(price > 0)) return whole / 1_000_000n
	// A dollar's worth in base units: 10^decimals / price, with the price's digits kept as an integer ratio.
	const [int, frac = ''] = price.toFixed(12).split('.')
	const scaled = BigInt(int + frac)
	return scaled > 0n ? (10n ** BigInt(decimals) * 10n ** 12n) / scaled : 0n
}

// --- Filters ------------------------------------------------------------------------------------------------------------

export type Filters = {
	/** At least this much (base units); 0 for no floor. */
	min: bigint
	contracts: boolean
	/** Leave out module accounts and addresses nobody can spend from. */
	modules: boolean
	/** Addresses (inj1…) to leave out. */
	without: ReadonlySet<string>
}

export const NO_FILTERS: Filters = { min: 0n, contracts: false, modules: false, without: new Set() }

/** The holders the filters keep, in the same order. `kindOf`: what an address is, where it's known. */
export function filterHolders<T extends Holder>(holders: readonly T[], f: Filters, kindOf: (address: string) => Kind | undefined): T[] {
	if (!f.min && !f.contracts && !f.modules && !f.without.size) return holders.slice()
	return holders.filter((h) => {
		if (h.amount < f.min || f.without.has(h.address)) return false
		if (!f.contracts && !f.modules) return true
		const kind = kindOf(h.address)
		return !(f.contracts && kind === 'contract') && !(f.modules && (kind === 'module' || kind === 'burned'))
	})
}

/** 20-byte accounts are inj1 + 38 characters; 32-byte addresses (inj1 + 58) are CosmWasm contracts. */
export const isLongAddress = (address: string) => address.length === 62

// --- Files and sends ------------------------------------------------------------------------------------------------------

/** A CSV of holders: address, amount in tokens (exact), share of `whole` in percent (exact to 6 places). */
export function holdersCsv(holders: readonly Holder[], decimals: number, whole: bigint): string {
	const lines = ['address,amount,share_percent']
	for (const h of holders) lines.push(`${h.address},${toHuman(h.amount, decimals)},${percentText(h.amount, whole)}`)
	return lines.join('\n') + '\n'
}

/**
 * `total` divided in proportion to `weights`: each gets total × weight / sum of weights, rounded down, so what's sent
 * never exceeds `total`; `rest` is what that leaves. All zero when the weights sum to 0.
 */
export function proportional(total: bigint, weights: readonly bigint[]): { amounts: bigint[]; rest: bigint } {
	const whole = weights.reduce((a, b) => a + b, 0n)
	const amounts = weights.map((w) => (whole > 0n ? (total * w) / whole : 0n))
	return { amounts, rest: total - amounts.reduce((a, b) => a + b, 0n) }
}
