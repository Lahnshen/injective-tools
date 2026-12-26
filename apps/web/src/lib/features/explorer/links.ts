// What the explorer accepts and where it leads: search text to a page, addresses in their forms, ages.
import { bytesToHex, getAddress, type Hex } from 'viem'
import { bech32Decode, bech32Encode } from '$lib/bridge/bech32'
import { fmtAge, fmtDayTime } from '$lib/dates'
import { parseAccount } from '$lib/features/portfolio/address'

export const txPath = (hash: string) => `/explorer/tx/${hash}`
export const addressPath = (address: string) => `/explorer/address/${address}`
export const blockPath = (height: number | string) => `/explorer/block/${height}`

/** A 32-byte hash (with or without 0x, any case) as the explorer API wants it: 0x… lowercase. Undefined otherwise. */
export function txHash(text: string): string | undefined {
	const hex = text.trim().replace(/^0x/i, '')
	return /^[0-9a-fA-F]{64}$/.test(hex) ? `0x${hex.toLowerCase()}` : undefined
}

/**
 * An address the explorer can show: an account or contract (inj1… or 0x…, the same 20 bytes in both forms) or a
 * validator (injvaloper…, whose own account is the same bytes as inj1…). Injective's contract addresses are 20 bytes
 * too, and the explorer API takes no other length.
 */
export type ExplorerAddress = { validator?: string; injective: string; evm: Hex }

export function parseAddress(input: string): ExplorerAddress | undefined {
	// Bech32 is case-insensitive (a QR code's is upper case); hex keeps its case (the EIP-55 checksum), but not its 0X.
	const trimmed = input.trim()
	const account = parseAccount(/^inj/i.test(trimmed) ? trimmed.toLowerCase() : trimmed.replace(/^0X/, '0x'))
	if (account) return account
	const text = trimmed.toLowerCase()
	if (!text.startsWith('injvaloper1')) return
	const decoded = bech32Decode(text)
	if (decoded?.prefix !== 'injvaloper' || decoded.bytes.length !== 20) return
	return { validator: text, injective: bech32Encode('inj', decoded.bytes), evm: getAddress(bytesToHex(decoded.bytes)) }
}

/** Where search text leads: a transaction, an address or a block page; undefined when it is none of them. */
export function searchPath(input: string): string | undefined {
	const text = input.trim()
	const hash = txHash(text)
	if (hash) return txPath(hash)
	if (/^\d+$/.test(text) && Number(text) > 0) return blockPath(Number(text))
	if (parseAddress(text)) return addressPath(/^0x/i.test(text) ? text.replace(/^0X/, '0x') : text.toLowerCase())
}

/** A time (ms) as a detail page shows it, one value: 'Dec 24, 19:37, 1m ago'. */
export const when = (ms: number, now: number) => `${fmtDayTime(ms, now)}, ${fmtAge(ms, now)} ago`

/** A block height with thousands separators: 197,419,734. */
export const height = (h: number) => h.toLocaleString('en-US')

/** An in-app explorer link (hash, height, address): body text, underlined on hover. */
export const LINK = 'text-foreground underline-offset-2 hover:underline'

/**
 * The link that opens a table row: it covers the whole row (the row needs `relative`), so a click anywhere on it opens
 * the page, and the focus ring outlines the row. Another link in the row needs `relative z-10` to stay clickable.
 */
export const ROW_LINK =
	"outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"

/** An animation's duration, or 0 for someone who asked for less motion. */
export const motion = (ms: number) => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms)
