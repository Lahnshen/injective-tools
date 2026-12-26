// Exchange orders as the order describers need them: read from a message's (or an event's) fields, then put in whole
// units. v2 messages and events carry human numbers (whole quote per whole base, whole base, whole quote); v1beta1 ones
// carry chain units that depend on the market's decimals:
// - spot: price in quote base units per base base unit (× 10^(quoteDecimals − baseDecimals)), quantity in base base units;
// - derivatives and binary options: price, margin and trigger price in quote base units, quantity already whole.
//   (Binary options: margin = price × quantity holds in quote base units, so the price scale is the quote's decimals;
//   on every mainnet binary market oracleScaleFactor equals them anyway.)
import { parseAddress } from '../links'
import type { MarketInfo } from './lookups'
import { obj, shiftDec, str } from './parts'
import type { Value } from './types'

export type Family = 'spot' | 'derivative' | 'binary'

/** 'human': whole units (v2). 'chain': v1beta1 units, which need the market's decimals. */
export type Units = 'human' | 'chain'

/** The OrderType enum by number: old transactions may carry the number instead of the name. */
const ORDER_TYPES = ['UNSPECIFIED', 'BUY', 'SELL', 'STOP_BUY', 'STOP_SELL', 'TAKE_BUY', 'TAKE_SELL', 'BUY_PO', 'SELL_PO', 'BUY_ATOMIC', 'SELL_ATOMIC']

function orderTypeName(v: unknown): string {
	if (typeof v === 'number') return ORDER_TYPES[v] ?? String(v)
	if (typeof v !== 'string') return ''
	return /^\d+$/.test(v) ? (ORDER_TYPES[Number(v)] ?? v) : v.toUpperCase()
}

export type Order = {
	marketId: string
	/** As sent: a v2 order may leave it empty (the sender's default subaccount) or give a nonce ('1'). */
	subaccountId: string
	feeRecipient: string
	/** 'BUY', 'SELL_PO', 'STOP_SELL'… */
	type: string
	isBuy: boolean
	price: string
	quantity: string
	/** Derivatives and binary options; '' for spot. 0 means reduce-only. */
	margin: string
	/** '' when the order has none. */
	triggerPrice: string
	cid: string
	/** v2: the block after which the order expires; '' or '0' when it doesn't. */
	expirationBlock: string
}

/** A decimal field that may be null or missing: '' then. */
const dec = (v: Value | undefined, key: string) => str(v, key)

/** An order as a message (or an event) gives it: `{ market_id, order_info: {…}, order_type, margin, trigger_price }`. */
export function readOrder(v: Value | undefined, marketId = ''): Order {
	const info = obj(v, 'order_info')
	const type = orderTypeName(v?.order_type)
	return {
		marketId: str(v, 'market_id') || marketId,
		subaccountId: str(info, 'subaccount_id'),
		feeRecipient: str(info, 'fee_recipient'),
		type,
		isBuy: type.includes('BUY'),
		price: dec(info, 'price'),
		quantity: dec(info, 'quantity'),
		margin: dec(v, 'margin'),
		triggerPrice: dec(v, 'trigger_price'),
		cid: str(info, 'cid'),
		expirationBlock: str(v, 'expiration_block'),
	}
}

/** The order in whole units; undefined when it is in chain units of a market nobody knows (never guess decimals). */
export function humanize(o: Order, units: Units, family: Family, m: MarketInfo | undefined): Order | undefined {
	if (units === 'human') return o
	if (!m) return
	const shift = (x: string, places: number) => (x ? shiftDec(x, places) : x)
	if (family === 'spot') {
		const p = m.baseDecimals - m.quoteDecimals
		return { ...o, price: shift(o.price, p), triggerPrice: shift(o.triggerPrice, p), quantity: shift(o.quantity, -m.baseDecimals) }
	}
	const q = -m.quoteDecimals
	return { ...o, price: shift(o.price, q), margin: shift(o.margin, q), triggerPrice: shift(o.triggerPrice, q) }
}

/**
 * A subaccount id as sent, made whole: v2 orders may leave it empty (the sender's default subaccount) or give a nonce
 * ('1'); the id is then the sender's 20 bytes and the nonce in 12.
 */
export function subaccountIdOf(id: string, sender: string): string {
	if (/^0x[0-9a-fA-F]{64}$/.test(id)) return id.toLowerCase()
	const nonce = id === '' ? 0n : /^\d{1,6}$/.test(id) ? BigInt(id) : undefined
	const evm = parseAddress(sender)?.evm
	if (nonce === undefined || !evm) return id
	return `${evm.toLowerCase()}${nonce.toString(16).padStart(24, '0')}`
}

/** An order type's flavor for the 'Type' row: post-only, stop, take profit, atomic. */
export function typeFlavors(type: string): string[] {
	const out: string[] = []
	if (type.endsWith('_PO')) out.push('Post-only')
	if (type.startsWith('STOP_')) out.push('Stop')
	if (type.startsWith('TAKE_')) out.push('Take profit')
	if (type.endsWith('_ATOMIC')) out.push('Atomic')
	return out
}

// --- Exact decimal arithmetic (no floats on amounts) ---------------------------------------------------------------------

type Dec = { n: bigint; scale: number }

function parseDec(s: string): Dec | undefined {
	const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s.trim())
	if (!m || (!m[2] && !m[3])) return
	const frac = m[3] ?? ''
	return { n: BigInt(`${m[1]}${m[2] || '0'}${frac}`), scale: frac.length }
}

const decString = (d: Dec) => shiftDec(d.n.toString(), -d.scale)

/** A decimal string without trailing zeros ('28.000' → '28'); the input when it isn't one. */
export const canon = (s: string) => (parseDec(s) ? shiftDec(s, 0) : s)

/** True for '', '0', '0.000…' and null-ish fields. */
export const isZero = (s: string) => !s || parseDec(s)?.n === 0n

export function mulDec(a: string, b: string): string | undefined {
	const x = parseDec(a)
	const y = parseDec(b)
	return x && y ? decString({ n: x.n * y.n, scale: x.scale + y.scale }) : undefined
}

export function addDec(a: string, b: string): string | undefined {
	const x = parseDec(a)
	const y = parseDec(b)
	if (!x || !y) return
	const scale = Math.max(x.scale, y.scale)
	return decString({ n: x.n * 10n ** BigInt(scale - x.scale) + y.n * 10n ** BigInt(scale - y.scale), scale })
}

/** a / b with `places` decimals (rounded down); undefined for b = 0. */
export function divDec(a: string, b: string, places = 18): string | undefined {
	const x = parseDec(a)
	const y = parseDec(b)
	if (!x || !y || y.n === 0n) return
	return decString({ n: (x.n * 10n ** BigInt(y.scale + places)) / (y.n * 10n ** BigInt(x.scale)), scale: places })
}

/** Two decimal strings with the same value ('1.50' and '1.5'). */
export const sameDec = (a: string, b: string) => !!a && !!b && canon(a) === canon(b)
