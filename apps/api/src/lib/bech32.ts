// Bech32 (BIP-173) with its checksum verified, so a mistyped or made-up inj1… address is rejected here instead of costing
// upstream calls and cache entries. Bech32 only (not bech32m): Cosmos addresses use the original checksum.

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
const MAX_LENGTH = 90

function polymod(values: number[]): number {
	let chk = 1
	for (const v of values) {
		const top = chk >>> 25
		chk = ((chk & 0x1ffffff) << 5) ^ v
		for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GENERATOR[i]!
	}
	return chk
}

/** The prefix as the checksum sees it: each character's high bits, a zero, then its low bits. */
const expandPrefix = (prefix: string) => [...[...prefix].map((c) => c.charCodeAt(0) >> 5), 0, ...[...prefix].map((c) => c.charCodeAt(0) & 31)]

/** 5-bit groups to bytes. Undefined when the leftover padding is 5 bits or more, or not all zeros (BIP-173 requires both). */
function toBytes(words: number[]): Uint8Array | undefined {
	let acc = 0
	let bits = 0
	const out: number[] = []
	for (const w of words) {
		acc = ((acc << 5) | w) & 0xfff
		bits += 5
		if (bits >= 8) {
			bits -= 8
			out.push((acc >> bits) & 0xff)
		}
	}
	if (bits >= 5 || (acc << (8 - bits)) & 0xff) return undefined
	return Uint8Array.from(out)
}

/** Bytes to 5-bit groups, the last one filled up with zeros. */
function toWords(bytes: Uint8Array): number[] {
	let acc = 0
	let bits = 0
	const out: number[] = []
	for (const byte of bytes) {
		acc = ((acc << 8) | byte) & 0xfff
		bits += 8
		while (bits >= 5) {
			bits -= 5
			out.push((acc >> bits) & 31)
		}
	}
	if (bits > 0) out.push((acc << (5 - bits)) & 31)
	return out
}

/** `bytes` as a bech32 string starting with `prefix`. */
export function encodeBech32(prefix: string, bytes: Uint8Array): string {
	const words = toWords(bytes)
	const checksum = polymod([...expandPrefix(prefix), ...words, 0, 0, 0, 0, 0, 0]) ^ 1
	const tail = Array.from({ length: 6 }, (_, i) => (checksum >> (5 * (5 - i))) & 31)
	return `${prefix}1${[...words, ...tail].map((w) => CHARSET[w]).join('')}`
}

/** The prefix (lower case) and data bytes of a bech32 string, or undefined when it isn't valid bech32. */
export function decodeBech32(s: string): { prefix: string; bytes: Uint8Array } | undefined {
	if (s.length > MAX_LENGTH || /[^\x21-\x7e]/.test(s)) return undefined
	const lower = s.toLowerCase()
	if (s !== lower && s !== s.toUpperCase()) return undefined // mixed case is invalid
	// The separator is the last '1'; the prefix has at least one character and the data at least the 6-character checksum.
	const sep = lower.lastIndexOf('1')
	if (sep < 1 || lower.length - sep - 1 < 6) return undefined
	const prefix = lower.slice(0, sep)
	const words = [...lower.slice(sep + 1)].map((c) => CHARSET.indexOf(c))
	if (words.includes(-1)) return undefined
	if (polymod([...expandPrefix(prefix), ...words]) !== 1) return undefined
	const bytes = toBytes(words.slice(0, -6))
	return bytes && { prefix, bytes }
}
