// A CosmWasm contract call, read the same way whatever carried it: MsgExecuteContract (msg an object, funds a coin
// list), wasmx MsgExecuteContractCompat (msg a JSON string, funds a coin string or "0"), or a CW20/CW721 `send` hook
// (msg base64 JSON, funds the tokens sent). Plus the event readers the contract describers share. Pure.
import type { Coin, ExplorerEvent } from '../api'
import { asCoins, humanizeName, str } from './parts'
import type { DescribeContext, Description, Value } from './types'

/** What a known call's describer reads: the context, and the events that are this call's (see ownEvents). */
export type Env = { ctx: DescribeContext; events: ExplorerEvent[] }

/** A call a describer recognizes: its table label (sync, from the message alone) and its description. */
export type Known = { label: string; describe(env: Env): Description | Promise<Description> }

/** Recognizes a call from its message alone, or answers undefined. */
export type Matcher = (call: Call) => Known | undefined

export const known = (label: string, describe: Known['describe']): Known => ({ label, describe })

/** A non-empty string field. */
export const isStr = (v: unknown): v is string => typeof v === 'string' && v !== ''

export type Call = {
	sender: string
	contract: string
	/** The execute message, or undefined when it isn't JSON. */
	msg: Value | undefined
	/** Its single top-level key ('swap_min_output'), or '' when there isn't exactly one. */
	method: string
	/** The method's arguments ({} when it takes none). */
	args: Value
	funds: Coin[]
	/** The message as written (JSON, pretty when it parses), for the Message row. */
	raw: string
}

const isObject = (v: unknown): v is Value => !!v && typeof v === 'object' && !Array.isArray(v)

/** JSON text as a value, or undefined. */
export function parseJson(text: string): unknown {
	try {
		return JSON.parse(text)
	} catch {
		return undefined
	}
}

/** A base64 hook message (CW20 send, CW721 send_nft) as text: '' for an empty one, undefined when it isn't base64. */
export function fromBase64(b64: string): string | undefined {
	try {
		return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
	} catch {
		return undefined
	}
}

export const prettyJson = (v: unknown) => JSON.stringify(v, null, 2)

/** A call from its parts; `msg` may be an object, a JSON string or anything else. */
export function makeCall(sender: string, contract: string, msg: unknown, funds: Coin[]): Call {
	const parsed = typeof msg === 'string' ? parseJson(msg) : msg
	const obj = isObject(parsed) ? parsed : undefined
	const keys = obj ? Object.keys(obj) : []
	const method = keys.length === 1 ? keys[0] : ''
	const inner = method ? obj![method] : undefined
	return {
		sender,
		contract,
		msg: obj,
		method,
		args: isObject(inner) ? inner : {},
		funds,
		raw: obj ? prettyJson(obj) : typeof msg === 'string' ? msg : JSON.stringify(msg ?? null),
	}
}

/** MsgExecuteContract / MsgExecuteContractCompat fields as a call. */
export const parseCall = (v: Value): Call => makeCall(str(v, 'sender'), str(v, 'contract'), v.msg, asCoins(v.funds))

/** 'execute_orders_multiple' → 'Execute orders multiple'; 'trailing_arithmetic_l_p' → 'Trailing arithmetic LP'. */
export function humanizeKey(key: string): string {
	// camelCase keys (rare in CosmWasm) read like Go names.
	if (/[a-z]\d*[A-Z]|[A-Z]{2}[a-z]/.test(key)) return humanizeName(key)
	const out: string[] = []
	for (const w of key.split(/[_\s]+/).filter(Boolean)) {
		const prev = out.at(-1)
		// serde splits an acronym into single letters (trailing_arithmetic_l_p): join them back (LP).
		if (w.length === 1 && prev !== undefined && /^[A-Z]+$/.test(prev)) out[out.length - 1] = prev + w.toUpperCase()
		else out.push(w.length === 1 ? w.toUpperCase() : w.toLowerCase())
	}
	const text = out.join(' ')
	return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Lower-case first letter, for a method name inside a sentence: 'Execute orders multiple' → 'execute orders multiple'. */
export const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** A function's name after the word "Call": 'execute_buyback' → 'execute buyback', 'callDiamond' → 'diamond'. */
export const called = (name: string): string => lower(humanizeKey(name)).replace(/^call (?=\S)/, '')

/** A CW20 contract address as the token registry's denom; any other denom unchanged. */
export const tokenDenom = (denomOrCw20: string) => (/^inj1[02-9ac-hj-np-z]{38}([02-9ac-hj-np-z]{20})?$/.test(denomOrCw20) ? `cw20:${denomOrCw20}` : denomOrCw20)

/**
 * The denom an asset field names, in any of the shapes contracts use: Terraswap/Astroport { native_token: { denom } } |
 * { token: { contract_addr } }, Hydro/Neptune { native: denom } | { cw20: addr }, or a bare denom string.
 */
export function assetDenom(info: unknown): string | undefined {
	if (typeof info === 'string') return info ? tokenDenom(info) : undefined
	if (!isObject(info)) return
	const native = info.native_token
	if (isObject(native) && typeof native.denom === 'string') return native.denom
	const token = info.token
	if (isObject(token) && typeof token.contract_addr === 'string') return `cw20:${token.contract_addr}`
	if (typeof info.native === 'string') return info.native
	if (typeof info.cw20 === 'string') return `cw20:${info.cw20}`
	if (typeof info.denom === 'string') return info.denom
}

/** A base-unit amount as an integer string: FPDecimal answers can carry a fraction ('1970000000000000000.5'). */
export const wholeUnits = (s: string) => s.split('.')[0] || '0'

export const isAmount = (s: unknown): s is string => typeof s === 'string' && /^\d+(\.\d+)?$/.test(s)

// --- Events ------------------------------------------------------------------------------------------------------------

/**
 * The events that belong to this call: all of the message's when it is the transaction's top-level message, or the only
 * message of an authz exec (whose events are its parent's). Several messages in one exec share one event list that
 * can't be told apart, so their outcomes are left out. A failed transaction has none.
 */
export function ownEvents(value: Value, ctx: DescribeContext): ExplorerEvent[] {
	if (ctx.tx.code !== 0) return []
	const top = ctx.tx.messages?.[ctx.msgIndex]
	if (!top) return []
	if (top.value === value) return ctx.events
	const inner = top.value?.msgs
	return Array.isArray(inner) && inner.length === 1 ? ctx.events : []
}

/** An event attribute's value ('' when absent). */
export const attr = (e: ExplorerEvent, key: string) => e.attributes?.find((a) => a.key === key)?.value ?? ''

/** The wasm events a contract emitted ('wasm' and 'wasm-<name>'). */
export const wasmEvents = (events: ExplorerEvent[], contract: string) =>
	events.filter((e) => (e.type === 'wasm' || e.type.startsWith('wasm-')) && attr(e, '_contract_address') === contract)

/**
 * What an address received in these events: bank transfers to it, and CW20 tokens sent or minted to it (wasm events
 * with action transfer/send/mint and `to`). Summed per denom, in order of first arrival.
 */
export function received(events: ExplorerEvent[], address: string): Coin[] {
	const sums = new Map<string, bigint>()
	const add = (denom: string, amount: string) => {
		if (!/^\d+$/.test(amount)) return
		sums.set(denom, (sums.get(denom) ?? 0n) + BigInt(amount))
	}
	for (const e of events) {
		if (e.type === 'transfer' && attr(e, 'recipient') === address) {
			for (const c of asCoins(attr(e, 'amount'))) add(c.denom, c.amount)
		} else if (e.type === 'wasm' && attr(e, 'to') === address && /^(transfer|send|mint)$/.test(attr(e, 'action'))) {
			add(`cw20:${attr(e, '_contract_address')}`, attr(e, 'amount'))
		}
	}
	return [...sums].filter(([, a]) => a > 0n).map(([denom, amount]) => ({ denom, amount: amount.toString() }))
}

/** The number of events of a type. */
export const count = (events: ExplorerEvent[], type: string) => events.filter((e) => e.type === type).length
