// The names of EVM functions and events by their selector (4 bytes) or topic (32 bytes), from Sourcify's signature
// database (https://api.4byte.sourcify.dev). Anyone can submit a name there, so what it answers is checked: filtered
// entries are dropped, a name must be exactly a Solidity signature and hash to the selector it is filed under, and among
// several the one seen in a verified contract wins. A known name never changes: it is kept for good (memory and
// .data/evm-signatures.json); an unknown one is asked again after a day.
import { keccak256, toBytes } from 'viem'
import { getJson } from './http'
import { readData, writeData } from './store'

const LOOKUP = 'https://api.4byte.sourcify.dev/signature-database/v1/lookup'
const TIMEOUT_MS = 8_000
const FILE = 'evm-signatures.json'
const UNKNOWN_TTL_MS = 24 * 60 * 60_000
const MAX_UNKNOWN = 5_000
const SAVE_EVERY_MS = 60_000
/** Selectors per request to the database: its URLs stay short. */
const CHUNK = 50

export type Kind = 'function' | 'event'
export type Entry = { name: string; filtered?: boolean; hasVerifiedContract?: boolean }
export type Names = { functions: Record<string, string>; events: Record<string, string> }

const SELECTOR = /^0x[0-9a-f]{8}$/
const TOPIC = /^0x[0-9a-f]{64}$/

/** A selector or topic, lower-cased; undefined when it isn't one of `kind`. */
export function parseHash(kind: Kind, text: string): string | undefined {
	const hex = text.trim().toLowerCase()
	return (kind === 'function' ? SELECTOR : TOPIC).test(hex) ? hex : undefined
}

// --- Checking a name ---------------------------------------------------------------------------------------------------

const ELEMENTARY = /^(address|bool|string|bytes|function|u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?|bytes([1-9]|[12][0-9]|3[0-2]))$/

/** One parameter's type: an elementary type or a tuple "(…)", each followed by array suffixes ("[]", "[3]"). */
function validType(type: string): boolean {
	const arrays = /(\[\d*\])*$/.exec(type)![0]
	if (arrays && /\[0\d*\]/.test(arrays)) return false
	const base = type.slice(0, type.length - arrays.length)
	if (base.startsWith('(') && base.endsWith(')')) return validList(base.slice(1, -1))
	return ELEMENTARY.test(base)
}

/** A comma-separated list of types (maybe empty), split at the top level of brackets only. */
function validList(list: string): boolean {
	if (list === '') return true
	const parts: string[] = []
	let depth = 0
	let start = 0
	for (let i = 0; i < list.length; i++) {
		const ch = list[i]
		if (ch === '(') depth++
		else if (ch === ')' && --depth < 0) return false
		else if (ch === ',' && depth === 0) {
			parts.push(list.slice(start, i))
			start = i + 1
		}
	}
	if (depth !== 0) return false
	parts.push(list.slice(start))
	return parts.every((p) => p !== '' && validType(p))
}

/** True when `name` is exactly a Solidity signature: `name(types)`, no spaces, no parameter names, at most 400 characters. */
export function validSignature(name: string): boolean {
	if (name.length > 400) return false
	const m = /^([A-Za-z_$][A-Za-z0-9_$]*)\((.*)\)$/.exec(name)
	return !!m && validList(m[2]!)
}

/** The selector (functions) or topic (events) a signature hashes to. */
export function hashOf(kind: Kind, signature: string): string {
	const hash = keccak256(toBytes(signature))
	return kind === 'function' ? hash.slice(0, 10) : hash
}

/**
 * The name to show for `hash` among the database's entries: not filtered, a valid signature that hashes to it; one seen
 * in a verified contract before one that wasn't, else the first.
 */
export function pickName(kind: Kind, hash: string, entries: Entry[] | undefined): string | undefined {
	const usable = (entries ?? []).filter((e) => !e.filtered && typeof e.name === 'string' && validSignature(e.name) && hashOf(kind, e.name) === hash)
	return (usable.find((e) => e.hasVerifiedContract) ?? usable[0])?.name
}

// --- The cache ---------------------------------------------------------------------------------------------------------

const known: Names = { functions: {}, events: {} }
/** Hashes nobody knew, with when they were asked; in insertion order, so the oldest go first. */
const unknown = new Map<string, number>()
let loaded: Promise<void> | undefined
let dirty = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

const bucket = (kind: Kind) => (kind === 'function' ? known.functions : known.events)

function load() {
	loaded ??= readData<Names>(FILE).then((saved) => {
		for (const kind of ['function', 'event'] as const) {
			const from = kind === 'function' ? saved?.functions : saved?.events
			for (const [hash, name] of Object.entries(from ?? {})) if (parseHash(kind, hash) === hash && validSignature(name)) bucket(kind)[hash] = name
		}
	})
	return loaded
}

/** Writes the file at most once a minute: a page of logs adds names one request after the other. */
function scheduleSave() {
	dirty = true
	saveTimer ??= setTimeout(() => {
		saveTimer = undefined
		if (!dirty) return
		dirty = false
		void writeData(FILE, known)
	}, SAVE_EVERY_MS)
}

function rememberUnknown(key: string) {
	unknown.delete(key)
	unknown.set(key, Date.now())
	while (unknown.size > MAX_UNKNOWN) unknown.delete(unknown.keys().next().value!)
}

const recentlyUnknown = (key: string) => {
	const at = unknown.get(key)
	return at !== undefined && Date.now() - at < UNKNOWN_TTL_MS
}

type Answer = { ok?: boolean; result?: { function?: Record<string, Entry[] | null>; event?: Record<string, Entry[] | null> } }

async function ask(functions: string[], events: string[]): Promise<void> {
	const query = new URLSearchParams()
	if (functions.length) query.set('function', functions.join(','))
	if (events.length) query.set('event', events.join(','))
	const answer = await getJson<Answer>(`${LOOKUP}?${query}`, {}, TIMEOUT_MS)
	if (!answer.ok || !answer.result) return
	let added = false
	for (const [kind, list] of [['function', functions], ['event', events]] as const) {
		const got = kind === 'function' ? answer.result.function : answer.result.event
		for (const hash of list) {
			const name = pickName(kind, hash, got?.[hash] ?? undefined)
			if (name) {
				bucket(kind)[hash] = name
				added = true
			} else rememberUnknown(`${kind}:${hash}`)
		}
	}
	if (added) scheduleSave()
}

/**
 * The names of these selectors and topics (already checked and lower-cased); what nobody knows is absent. When the
 * database fails, what's known already is the answer.
 */
export async function namesOf(functions: string[], events: string[]): Promise<Names> {
	await load()
	const missing = (kind: Kind, list: string[]) => list.filter((h) => !(h in bucket(kind)) && !recentlyUnknown(`${kind}:${h}`))
	const fns = missing('function', functions)
	const evs = missing('event', events)
	const chunks: [string[], string[]][] = []
	for (let i = 0; i < Math.max(fns.length, evs.length); i += CHUNK) chunks.push([fns.slice(i, i + CHUNK), evs.slice(i, i + CHUNK)])
	await Promise.all(
		chunks.map(([f, e]) =>
			ask(f, e).catch((err) => console.error('signature database:', err instanceof Error ? err.message : err)),
		),
	)
	const pick = (kind: Kind, list: string[]) => Object.fromEntries(list.flatMap((h) => (bucket(kind)[h] ? [[h, bucket(kind)[h]!]] : [])))
	return { functions: pick('function', functions), events: pick('event', events) }
}
