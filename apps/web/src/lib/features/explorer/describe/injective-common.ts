// Helpers the describers of Injective's own modules (injective.ts, injective-oracle.ts, injective-evm.ts) share:
// fields under either of their names, typed events, tokens named in a sentence, governance parameter updates.
import type { Address } from 'viem'
import type { Coin } from '../api'
import { tokenInfo } from './lookups'
import { address, amount, asCoin, code, fmtDec, link, obj, parseCoins, row, rows, text, time, value } from './parts'
import type { DescribeContext, MsgSpec, Part, Value } from './types'

/**
 * A field by any of its names. The explorer gives fields in snake_case, except the few whose proto sets a JSON name
 * (`burnFromAddress`, `requestIDs`): asking for both keeps a describer right whichever it gets.
 */
export function pick(v: Value | undefined, ...keys: string[]): unknown {
	for (const k of keys) if (v?.[k] !== undefined && v[k] !== null) return v[k]
}

/** A string (or number) field under any of its names, as a string; '' when missing. */
export function pickStr(v: Value | undefined, ...keys: string[]): string {
	const x = pick(v, ...keys)
	return typeof x === 'string' ? x : typeof x === 'number' || typeof x === 'bigint' ? String(x) : ''
}

/** A list field under any of its names, or []. */
export const pickList = (v: Value | undefined, ...keys: string[]): unknown[] => {
	const x = pick(v, ...keys)
	return Array.isArray(x) ? x : []
}

/** Values of a list that are objects (skipping anything else). */
export const objects = (list: unknown[]): Value[] => list.filter((x): x is Value => !!x && typeof x === 'object' && !Array.isArray(x))

/** Values of a list as strings (numbers too). */
export const strings = (list: unknown[]): string[] => list.map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : ''))

/** A coin field under any of its names. */
export const pickCoin = (v: Value | undefined, ...keys: string[]): Coin | undefined => asCoin(pick(v, ...keys))

// --- Events ------------------------------------------------------------------------------------------------------------

/** Each event of a type, its attributes as key → value (for a repeated key, the first). */
export function eventsOf(ctx: DescribeContext, type: string): Record<string, string>[] {
	return ctx.events
		.filter((e) => e.type === type)
		.map((e) => {
			const out: Record<string, string> = {}
			for (const a of e.attributes ?? []) out[a.key] ??= a.value
			return out
		})
}

/** A typed event's attribute: its value is JSON ('"inj1…"', '{"denom":…}'); undefined when it isn't. */
export function json<T>(s: string | undefined): T | undefined {
	if (s === undefined) return
	try {
		return JSON.parse(s) as T
	} catch {
		return undefined
	}
}

/** The bank transfers of a message's events, in order. */
export function transfers(ctx: DescribeContext): { sender: string; recipient: string; coins: Coin[] }[] {
	return eventsOf(ctx, 'transfer').map((a) => ({ sender: a.sender ?? '', recipient: a.recipient ?? '', coins: parseCoins(a.amount) }))
}

// --- Parts -----------------------------------------------------------------------------------------------------------------

/** A token named in a sentence about it (not an amount of it): its symbol, the denom on hover. */
export async function tokenName(denom: string): Promise<Part> {
	const t = await tokenInfo(denom).catch(() => undefined)
	// Some listed tokens carry the symbol 'Unknown': their subdenom says more.
	const symbol = t?.symbol && t.symbol !== 'Unknown' ? t.symbol : denom.split('/').pop()
	return value(symbol || denom, { title: denom })
}

/**
 * An ERC-20 amount: with its symbol when the contract is a token the app lists (or the chain knows as a bank denom),
 * else the raw number in the contract's units, since its decimals are unknown here.
 */
export async function tokenAmount(contract: Address, raw: bigint): Promise<Part[]> {
	if (await listed(contract)) return [amount(`erc20:${contract}`, raw)]
	return [value(fmtDec(raw.toString()), { title: raw.toString() }), text(' units of '), address(contract)]
}

/**
 * Whether the app knows an ERC-20 as a token: listed, or read from its contract with a symbol. The token API answers
 * an address that isn't a token with a placeholder, which isn't one.
 */
export async function listed(contract: Address): Promise<boolean> {
	const t = await tokenInfo(`erc20:${contract}`).catch(() => undefined)
	return !!t && t.sources.length > 0 && !t.sources.includes('placeholder') && !/^0x/i.test(t.symbol)
}

/** A count with its noun: '1 price', '12 prices'. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** A unix time in seconds as a date; undefined when it isn't one. */
export function unixDate(seconds: string): Part | undefined {
	const n = Number(seconds)
	return Number.isFinite(n) && n > 0 ? time(n * 1000) : undefined
}

/** An RFC 3339 time ('2026-10-27T02:34:10.66Z') as a date; undefined when it doesn't parse. */
export function isoDate(s: string): Part | undefined {
	const ms = Date.parse(s)
	return Number.isFinite(ms) ? time(ms) : undefined
}

/** A duration in seconds in words: '14 days', '6 hours', '90 seconds'. */
export function duration(seconds: string): string {
	const s = Number(seconds.replace(/s$/, ''))
	if (!Number.isFinite(s)) return seconds
	if (s >= 86_400 && s % 3600 === 0) return plural(s / 86_400, 'day')
	if (s >= 3600 && s % 60 === 0) return plural(Math.round((s / 3600) * 10) / 10, 'hour')
	if (s >= 60 && s % 60 === 0) return plural(s / 60, 'minute')
	return plural(s, 'second')
}

/**
 * A URI from a token's metadata: https and IPFS (through a public gateway) as links, anything else as plain text, so
 * an arbitrary on-chain URL (http, data:, javascript:) is never made clickable.
 */
export function uriPart(uri: string): Part {
	const label = uri.length > 48 ? `${uri.slice(0, 28)}…${uri.slice(-12)}` : uri
	if (/^https:\/\//i.test(uri)) return link(uri, label)
	const cid = /^ipfs:\/\/(?:ipfs\/)?([\w./-]+)$/i.exec(uri)?.[1]
	if (cid) return link(`https://ipfs.io/ipfs/${cid}`, label)
	return value(label, { title: uri })
}

/** A row of one address ('Relayer', 'Authority'); left out when the address is empty. */
export const addressRow = (label: string, a: string) => (a ? row(label, address(a)) : undefined)

// --- Governance ----------------------------------------------------------------------------------------------------------

/**
 * MsgUpdateParams of a module: a governance proposal's message (the authority is the governance module). The new
 * parameters as JSON: they are technical, one value per field.
 */
export const updateParams = (module: string): MsgSpec => ({
	label: `Update ${module} params`,
	describe: (v) => {
		const params = obj(v, 'params')
		return {
			title: `Update ${module} params`,
			summary: [text(`Update the ${module} parameters`)],
			rows: rows(
				addressRow('Authority', pickStr(v, 'authority')),
				!!params && Object.keys(params).length > 0 && row('Parameters', code(JSON.stringify(params, null, 2))),
			),
		}
	},
})
