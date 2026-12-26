// Every form of what was recognised, as rows of label and value: the converter's box lists them, each with a copy button.
// Pure, like detect.ts: what needs the network (a token's price, an IBC path, a block's time) is added by the components.
import { bytesToHex, getAddress, keccak256, sha256, toFunctionSelector, type Hex } from 'viem'
import { bech32Encode } from '$lib/bridge/bech32'
import { toHuman } from '$lib/format'
import { relative } from './dates'
import type { AddressFrom } from './detect'

export type Row = {
	label: string
	value: string
	/** A short explanation, in an InfoTip after the label. */
	info?: string
	/** Not mono: words, not data (a token's name, "3 hours ago"). */
	plain?: boolean
}

const OTHER_CHAIN_INFO = 'The same key only if the other chain uses Ethereum keys; Cosmos and Osmosis don’t'

/** The default subaccount of an account: its 20 bytes, then twelve zero bytes (number 0). */
export const defaultSubaccount = (bytes: Uint8Array) => `${bytesToHex(bytes)}${'0'.repeat(24)}`

/** A subaccount id from its owner (0x…) and number. */
export const subaccountId = (owner: Hex, number: bigint) => `${owner.toLowerCase()}${number.toString(16).padStart(24, '0')}`

export function addressRows(from: AddressFrom, prefix: string, bytes: Uint8Array): Row[] {
	const raw: Row = { label: 'Raw bytes', value: bytesToHex(bytes) }
	if (from === 'valcons')
		return [
			{ label: 'Consensus', value: bech32Encode('injvalcons', bytes), info: 'A validator’s signing key, not an account: it has no other forms' },
			{ label: 'Hex', value: bytesToHex(bytes).slice(2).toUpperCase() },
		]
	if (bytes.length === 32) {
		const rows: Row[] = [{ label: 'Injective', value: bech32Encode('inj', bytes), info: 'A CosmWasm contract: it has no EVM address' }, raw]
		if (from === 'other') rows.unshift({ label: prefix, value: bech32Encode(prefix, bytes) })
		return rows
	}
	const rows: Row[] = [
		{ label: 'Injective', value: bech32Encode('inj', bytes), info: from === 'other' ? OTHER_CHAIN_INFO : undefined },
		{ label: 'EVM', value: getAddress(bytesToHex(bytes)), info: from === 'other' ? OTHER_CHAIN_INFO : undefined },
		{ label: 'Validator', value: bech32Encode('injvaloper', bytes), info: 'Only a validator’s own account has one that’s in use' },
		{ label: 'Default subaccount', value: defaultSubaccount(bytes), info: 'The account’s trading subaccount on Injective’s exchange (number 0)' },
		raw,
	]
	if (from === 'other') rows.unshift({ label: prefix, value: bech32Encode(prefix, bytes) })
	return rows
}

export function subaccountRows(owner: Hex, number: bigint): Row[] {
	const bytes = Uint8Array.from(owner.slice(2).match(/../g)!, (b) => parseInt(b, 16))
	return [
		{ label: 'Subaccount', value: subaccountId(owner, number) },
		{ label: 'Owner', value: bech32Encode('inj', bytes) },
		{ label: 'Owner (EVM)', value: owner },
		{ label: 'Number', value: number.toString() },
	]
}

export function hashRows(hex: string): Row[] {
	return [
		{ label: 'Hex', value: `0x${hex}` },
		{ label: 'Without 0x', value: hex },
		{ label: 'Upper case', value: hex.toUpperCase() },
		{ label: 'Base64', value: toBase64(hexBytes(hex)) },
	]
}

/** An amount in its other units; `base` is exact (bigint), and so is every row but USD. */
export function amountRows(base: bigint, decimals: number, isInj: boolean): Row[] {
	const rows: Row[] = [{ label: 'Hex', value: `0x${base.toString(16)}` }]
	if (isInj) rows.unshift({ label: 'Gwei', value: toHuman(base, 9) })
	if (decimals) rows.push({ label: 'Scientific', value: scientific(base) })
	return rows
}

/** 1500000000000000000 → "1.5e18". */
function scientific(n: bigint): string {
	const digits = n.toString()
	if (n === 0n) return '0'
	const frac = digits.slice(1).replace(/0+$/, '')
	return `${digits[0]}${frac ? '.' + frac : ''}e${digits.length - 1}`
}

export function dateRows(ms: number, now: number): Row[] {
	const at = new Date(ms)
	return [
		{ label: 'Local', value: local(at), plain: true },
		{ label: 'UTC', value: `${utc(at)} UTC`, plain: true },
		{ label: 'ISO 8601', value: at.toISOString() },
		{ label: 'Unix seconds', value: String(Math.floor(ms / 1000)) },
		{ label: 'Unix milliseconds', value: String(ms) },
		{ label: 'From now', value: relative(ms, now), plain: true },
	]
}

const pad = (n: number) => String(n).padStart(2, '0')
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const local = (d: Date) => {
	const offset = -d.getTimezoneOffset()
	const zone = `GMT${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
	return `${d.getDate()} ${MONTH[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${zone}`
}
const utc = (d: Date) => `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`

/** UTF-8 text, when the bytes are that and can be read (no control characters but line breaks and tabs). */
function readableText(bytes: Uint8Array): string | undefined {
	if (!bytes.length) return
	try {
		const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
		return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ? undefined : text
	} catch {
		return
	}
}

/** A Solidity signature like "transfer(address,uint256)": its 4-byte selector is worth a row. */
const SIGNATURE = /^[a-zA-Z_$][\w$]*\((?:[\w$[\]]+(?:\s+\w+)?(?:\s*,\s*[\w$[\]]+(?:\s+\w+)?)*)?\)$/

type Calldata = { selector: string; words: string[] }

/** Calldata when the bytes look like it: a 4-byte selector, then whole 32-byte words. */
export function calldataOf(bytes: Uint8Array): Calldata | undefined {
	if (bytes.length < 36 || (bytes.length - 4) % 32) return
	const hex = bytesToHex(bytes).slice(2)
	const words = (hex.slice(8).match(/.{64}/g) ?? []).map((w) => `0x${w}`)
	return { selector: `0x${hex.slice(0, 8)}`, words }
}

export function bytesRows(bytes: Uint8Array, from: 'hex' | 'base64' | 'json' | 'text'): Row[] {
	const text = readableText(bytes)
	const rows: Row[] = []
	if (text !== undefined && SIGNATURE.test(text.trim())) rows.push({ label: 'Selector', value: toFunctionSelector(text.trim()), info: 'The first 4 bytes of the keccak-256 of the signature: how a contract call names its function' })
	if (from === 'json' && text !== undefined) rows.push({ label: 'JSON', value: JSON.stringify(JSON.parse(text), null, 2) })
	if (from !== 'hex') rows.push({ label: 'Hex', value: bytesToHex(bytes) })
	if (from !== 'base64') rows.push({ label: 'Base64', value: toBase64(bytes) })
	if (from !== 'text' && from !== 'json' && text !== undefined) rows.push({ label: 'Text', value: text })
	rows.push(
		{ label: 'Length', value: `${bytes.length} byte${bytes.length === 1 ? '' : 's'}`, plain: true },
		{ label: 'Keccak-256', value: keccak256(bytes) },
		{ label: 'SHA-256', value: sha256(bytes) },
	)
	return rows
}

export function toBase64(bytes: Uint8Array): string {
	let binary = ''
	for (const b of bytes) binary += String.fromCharCode(b)
	return btoa(binary)
}

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16))
