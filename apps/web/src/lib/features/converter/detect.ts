// What a piece of pasted text is: an address, an amount, a hash, a date, a denom, or plain bytes (hex, base64, JSON,
// text). Pure: nothing here reads the network. When the text could be several things, all of them come back, the likeliest
// first; plain text always comes last, since any text is some bytes.
import { getAddress, hexToBytes, type Hex } from 'viem'
import { bech32Decode } from '$lib/bridge/bech32'
import { wrongChecksum } from '$lib/bridge/eip55'
import { parseDate } from './dates'
import { parseNumber } from './numbers'

/** Where an address came from: its bytes are the same whatever the prefix. */
export type AddressFrom = 'inj' | 'evm' | 'valoper' | 'valcons' | 'other' | 'contract'

export type Detection =
	| { kind: 'address'; from: AddressFrom; prefix: string; bytes: Uint8Array; badChecksum?: boolean }
	/** An exchange subaccount id: the owner's 20 bytes, then its number in 12 bytes. */
	| { kind: 'subaccount'; owner: Hex; number: bigint }
	/** `number`: an exact decimal ("1500000", "0.0015"), never an exponent. `token`: what was typed after it ("inj"). */
	| { kind: 'amount'; number: string; token?: string }
	/** 64 hex characters, lowercase, without 0x. */
	| { kind: 'hash'; hex: string }
	| { kind: 'date'; ms: number; from: 'seconds' | 'ms' | 'text' }
	| { kind: 'block'; height: number }
	| { kind: 'denom'; denom: string }
	| { kind: 'bytes'; bytes: Uint8Array; from: 'hex' | 'base64' | 'json' | 'text' }
	/** Looks like something, and is wrong: a bech32 address whose checksum fails. */
	| { kind: 'mistake'; text: string }

export type Kind = Detection['kind']

const utf8 = new TextEncoder()

/** Unix seconds from 2001 to 2286, and milliseconds over the same years: what a timestamp looks like. */
const SECONDS = [1e9, 1e10] as const
const MILLIS = [1e12, 1e13] as const
/** A block height: anything up to ten digits (Injective is around 150 million). */
const MAX_HEIGHT = 1e10
/** A subaccount's number is small (0, 1, 2…): a hash read as one would have an absurd number. */
const MAX_SUBACCOUNT = 1_000_000n

export function detect(input: string): Detection[] {
	const text = input.trim()
	if (!text) return []
	// Addresses, hashes and hex are often pasted broken over lines or with spaces: those parts ignore whitespace.
	const solid = text.replace(/\s+/g, '')
	const found: Detection[] = []

	found.push(...addressOf(solid))
	found.push(...hexOf(solid))

	const denom = denomOf(solid)
	if (denom) found.push({ kind: 'denom', denom })

	found.push(...numberOf(text))

	const ms = parseDate(text)
	if (ms !== undefined) found.push({ kind: 'date', ms, from: 'text' })

	const json = jsonOf(text)
	if (json) found.push({ kind: 'bytes', bytes: utf8.encode(json), from: 'json' })
	// A denom has slashes, like base64: read as base64 it would only be noise.
	const base64 = denom ? undefined : base64Of(solid)
	if (base64) found.push({ kind: 'bytes', bytes: base64, from: 'base64' })
	found.push({ kind: 'bytes', bytes: utf8.encode(text), from: 'text' })
	return found
}

function addressOf(solid: string): Detection[] {
	// Without its 0x too: 40 hex characters are an address far more often than anything else.
	if (/^(0x)?[0-9a-f]{40}$/i.test(solid) && (/^0x/i.test(solid) || /[a-f]/i.test(solid))) {
		const hex = `0x${solid.replace(/^0x/i, '')}` as Hex
		return [{ kind: 'address', from: 'evm', prefix: 'inj', bytes: hexToBytes(hex), badChecksum: wrongChecksum(hex) || undefined }]
	}
	if (!/^[a-z]{1,20}1[02-9ac-hj-np-z]{20,}$/i.test(solid)) return []
	// Bech32 is one case or the other; a mixed one is still checked by its checksum, which doesn't care.
	const decoded = bech32Decode(solid.toLowerCase())
	// The shape of an address (a prefix, then 38 or more characters), and a checksum that fails: a character is wrong.
	if (!decoded) return /^[a-z]{2,15}1[02-9ac-hj-np-z]{38,}$/i.test(solid) ? [{ kind: 'mistake', text: 'This looks like an address, but a character is wrong (its checksum fails).' }] : []
	const { prefix, bytes } = decoded
	if (bytes.length !== 20 && bytes.length !== 32) return []
	const from: AddressFrom =
		prefix === 'inj' ? (bytes.length === 32 ? 'contract' : 'inj') : prefix === 'injvaloper' ? 'valoper' : prefix === 'injvalcons' ? 'valcons' : 'other'
	return [{ kind: 'address', from, prefix, bytes }]
}

/** 0x + 64 hex: a subaccount when its last 12 bytes are a small number, else a hash. Any other 0x… is bytes. */
function hexOf(solid: string): Detection[] {
	const bare = solid.replace(/^0x/i, '')
	const prefixed = bare.length !== solid.length
	if (!/^[0-9a-f]*$/i.test(bare) || !bare) return []
	const out: Detection[] = []
	if (bare.length === 64) {
		const hash: Detection = { kind: 'hash', hex: bare.toLowerCase() }
		const number = BigInt('0x' + bare.slice(40))
		const owner = bare.slice(0, 40)
		if (prefixed && number < MAX_SUBACCOUNT && !/^0+$/.test(owner)) out.push({ kind: 'subaccount', owner: getAddress('0x' + owner), number }, hash)
		else out.push(hash)
	}
	// Bare hex is bytes only when it can't be a number or a word: even length, digits and letters both.
	const bytesToo = bare.length % 2 === 0 && (prefixed || (bare.length >= 8 && /[a-f]/i.test(bare) && /\d/.test(bare)))
	if (bytesToo) out.push({ kind: 'bytes', bytes: hexToBytes(`0x${bare}`), from: 'hex' })
	return out
}

/** A bank denom or token id as the chain writes it. */
export function denomOf(solid: string): string | undefined {
	const ibc = solid.match(/^ibc\/([0-9a-f]{64})$/i)
	if (ibc) return `ibc/${ibc[1]!.toUpperCase()}`
	if (/^factory\/inj1[02-9ac-hj-np-z]{38,58}\/[\w./:-]+$/i.test(solid)) return solid
	const peggy = solid.match(/^peggy(0x[0-9a-f]{40})$/i)
	if (peggy) return `peggy${getAddress(peggy[1]!)}`
	const erc20 = solid.match(/^erc20:(0x[0-9a-f]{40})$/i)
	if (erc20) return `erc20:${getAddress(erc20[1]!)}`
	if (/^cw20:inj1[02-9ac-hj-np-z]{38,58}$/i.test(solid)) return solid.toLowerCase()
	if (solid.toLowerCase() === 'inj') return 'inj'
}

/** A number, maybe with a token after it ("1.5 inj"), and what a whole number could also be: a date, a block. */
function numberOf(text: string): Detection[] {
	if (/^0x/i.test(text)) return []
	const match = text.match(/^([+]?[\d.,_ ]*\d[\d.,_ ]*(?:e[+-]?\d+)?)\s*([a-z][\w./:-]{0,80})?$/i)
	if (!match) return []
	const number = parseNumber(match[1]!)
	if (number === undefined) return []
	const token = match[2]
	if (token) return /^e\d*$/i.test(token) ? [] : [{ kind: 'amount', number, token }]
	const amount: Detection = { kind: 'amount', number }
	if (number.includes('.') || number.length > 16) return [amount]
	const n = Number(number)
	const out: Detection[] = []
	if (n >= SECONDS[0] && n < SECONDS[1]) out.push({ kind: 'date', ms: n * 1000, from: 'seconds' })
	if (n >= MILLIS[0] && n < MILLIS[1]) out.push({ kind: 'date', ms: n, from: 'ms' })
	// A timestamp is the likelier reading of a ten- or thirteen-digit number; for anything else, an amount.
	out.push(amount)
	if (n >= 1 && n < MAX_HEIGHT) out.push({ kind: 'block', height: n })
	return out
}

function jsonOf(text: string): string | undefined {
	if (!/^[[{]/.test(text)) return
	try {
		return JSON.stringify(JSON.parse(text))
	} catch {
		return
	}
}

/**
 * Base64 when it can't be mistaken for a word: a multiple of 4 characters, and padding, + or /, or a mix of cases and
 * digits ("transfer" is valid base64, and isn't).
 */
function base64Of(solid: string): Uint8Array | undefined {
	if (solid.length < 8 || solid.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(solid)) return
	if (!/[+/=]/.test(solid) && !(/[a-z]/.test(solid) && /[A-Z]/.test(solid) && /\d/.test(solid))) return
	try {
		return Uint8Array.from(atob(solid), (c) => c.charCodeAt(0))
	} catch {
		return
	}
}
