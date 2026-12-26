// What an IBC packet carries and how it ended: its data (base64 JSON; ICS-20 token transfers by far the most), the
// denom an ICS-20 path stands for on Injective, the acknowledgement, the timeout, and the message's IBC events.
import { sha256 } from 'viem'
import type { ExplorerEvent } from '../api'
import { fmtDec, obj, str, text, time, value } from './parts'
import type { Part, Value } from './types'

// --- Packet data -------------------------------------------------------------------------------------------------------

/** Base64 as UTF-8 text; undefined when it isn't base64 of UTF-8. */
export function fromBase64(b64: string): string | undefined {
	try {
		const bin = atob(b64)
		return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
	} catch {
		return
	}
}

/** JSON text as an object; undefined when it isn't a JSON object. */
export function jsonObject(s: string | undefined): Value | undefined {
	if (!s) return
	try {
		const v: unknown = JSON.parse(s)
		return v && typeof v === 'object' && !Array.isArray(v) ? (v as Value) : undefined
	} catch {
		return
	}
}

/** An ICS-20 transfer's packet data. `denom` is the token's path as the sending chain knows it. */
export type TokenPacket = { denom: string; amount: string; sender: string; receiver: string; memo: string }

/** A packet's ICS-20 data, when it is a token transfer. */
export function tokenPacket(packet: Value | undefined): TokenPacket | undefined {
	const data = jsonObject(fromBase64(str(packet, 'data')))
	const amount = str(data, 'amount')
	if (!data || !str(data, 'denom') || !/^\d+$/.test(amount)) return
	return { denom: str(data, 'denom'), amount, sender: str(data, 'sender'), receiver: str(data, 'receiver'), memo: str(data, 'memo') }
}

/** A packet's data for reading: pretty JSON, plain text, or the base64 itself. */
export function packetDataText(packet: Value | undefined): string {
	const raw = str(packet, 'data')
	const decoded = fromBase64(raw)
	const json = jsonObject(decoded)
	if (json) return JSON.stringify(json, null, 2)
	// Binary (an interchain account's protobuf, say) isn't readable text even when it decodes: keep the base64.
	return decoded && !/[\u0000-\u0008\u000e-\u001f]/.test(decoded) ? decoded : raw
}

// --- Denoms ------------------------------------------------------------------------------------------------------------

/** The IBC voucher denom of a token path: 'transfer/channel-1/uatom' → 'ibc/C4CFF46F…' (sha256 of the path). */
const ibcDenom = (path: string) => `ibc/${sha256(new TextEncoder().encode(path)).slice(2).toUpperCase()}`

/**
 * The denom an ICS-20 path stands for on Injective: a path with hops ('transfer/channel-1/uatom') is an IBC voucher,
 * a bare denom ('inj', 'peggy0x…', 'factory/inj1…/x', 'erc20:0x…') is Injective's own token.
 */
export function localDenom(path: string): string {
	const parts = path.split('/')
	return parts.length >= 3 && /^channel-\d+$/.test(parts[1]) ? ibcDenom(path) : path
}

/**
 * The denom a received transfer credits on Injective. A token coming home carries our counterparty's hop first
 * ('transfer/channel-62/inj' from channel-62 is our own INJ); any other token gains our hop and becomes a voucher.
 */
export function receivedDenom(packet: Value | undefined, denom: string): string {
	const home = `${str(packet, 'source_port')}/${str(packet, 'source_channel')}/`
	if (denom.startsWith(home)) return localDenom(denom.slice(home.length))
	return ibcDenom(`${str(packet, 'destination_port')}/${str(packet, 'destination_channel')}/${denom}`)
}

// --- Acknowledgement and timeout ---------------------------------------------------------------------------------------

/** An acknowledgement's verdict: { "result": … } or { "error": "…" } (ICS-20 and most apps). */
export type Ack = { ok: true } | { ok: false; error: string }

export function parseAck(s: string | undefined): Ack | undefined {
	const ack = jsonObject(s)
	if (!ack) return
	if ('result' in ack) return { ok: true }
	if ('error' in ack) return { ok: false, error: str(ack, 'error') }
}

// Timestamps from 2^63 ns (the year 2262) up mean "no timeout": wallets send 2^64−1 for that.
const NO_TIMEOUT_NS = 2n ** 63n

/** When a packet times out: a block height on the receiving chain, a time, or both. [] when it never does. */
export function timeoutParts(height: Value | undefined, timestampNs: string): Part[] {
	const out: Part[] = []
	const h = str(height, 'revision_height')
	if (/^\d+$/.test(h) && h !== '0') out.push(value(`block ${fmtDec(h)}`, { title: `${str(height, 'revision_number') || '0'}-${h}` }))
	if (/^\d+$/.test(timestampNs) && timestampNs !== '0' && BigInt(timestampNs) < NO_TIMEOUT_NS) {
		const ms = Number(BigInt(timestampNs) / 1_000_000n)
		if (out.length) out.push(text(' or '))
		out.push(time(ms))
	}
	return out
}

/** A message's packet object (MsgRecvPacket, MsgAcknowledgement, MsgTimeout…). */
export const packetOf = (v: Value) => obj(v, 'packet')

// --- Events ------------------------------------------------------------------------------------------------------------

/** One event's attributes as a map (the first event of that type); undefined when the message didn't emit it. */
export function eventAttrs(events: ExplorerEvent[], type: string): Record<string, string> | undefined {
	const ev = events.find((e) => e.type === type)
	return ev ? Object.fromEntries((ev.attributes ?? []).map((a) => [a.key, a.value])) : undefined
}

/**
 * Why a received packet failed, from its events: an app's error event ('ibc-acknowledgement-error', with its keys
 * prefixed when a callback reverted, e.g. 'ibccallbackerror-error-context'), else the ack's own error.
 */
export function ackErrorDetail(events: ExplorerEvent[]): string | undefined {
	const ev = events.find((e) => e.type.endsWith('ibc-acknowledgement-error'))
	const attrs = ev?.attributes ?? []
	const pick = (suffix: string) => attrs.find((a) => a.key.endsWith(suffix))?.value
	return pick('error-context') || pick('error') || undefined
}
