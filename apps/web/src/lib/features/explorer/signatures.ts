// The names of EVM functions and events nobody decoded for us: from the app's API (Sourcify's signature database, checked
// there), each selector asked once for the page's life; and the calls every token takes, decoded with their parameter
// names. A name from the database has types only, and two functions can share a selector, so a decoding counts only
// when encoding its result again gives exactly the input.
import { decodeFunctionData, encodeFunctionData, parseAbiItem, toFunctionSelector, type AbiFunction, type AbiParameter, type Hex } from 'viem'
import { apiGet } from '$lib/api'
import { withTimeout } from '$lib/poll'
import type { BsParam, BsTx } from './evm'
import { STANDARD_ABI } from './evm-action'

/** What the API takes at once (apps/api/src/routes/explorer.ts). */
const MAX_FUNCTIONS = 60
const MAX_EVENTS = 40

type Names = { functions: Record<string, string>; events: Record<string, string> }

/** One promise per selector or topic; a failed one is forgotten, so it is asked again next time. */
const asked = new Map<string, Promise<string | undefined>>()

async function fetchNames(functions: string[], events: string[]): Promise<Names> {
	const query = new URLSearchParams()
	if (functions.length) query.set('functions', functions.join(','))
	if (events.length) query.set('events', events.join(','))
	return apiGet<Names>(`/explorer/signatures?${query}`)
}

/** Requests for these hashes, chunked to the API's limits; each hash gets its own promise in `asked`. */
function askFor(functions: string[], events: string[]) {
	for (let i = 0, j = 0; i < functions.length || j < events.length; i += MAX_FUNCTIONS, j += MAX_EVENTS) {
		const fns = functions.slice(i, i + MAX_FUNCTIONS)
		const evs = events.slice(j, j + MAX_EVENTS)
		const answer = fetchNames(fns, evs)
		for (const [kind, list] of [['f', fns], ['e', evs]] as const)
			for (const hash of list) {
				const key = `${kind}:${hash}`
				const p = answer.then((names) => (kind === 'f' ? names.functions : names.events)[hash])
				asked.set(key, p)
				p.catch(() => asked.delete(key))
			}
	}
}

/**
 * The names of these function selectors (0x + 8 hex) and event topics (0x + 64 hex): `{ functions, events }` by
 * lower-cased hash; what nobody knows, or couldn't be asked, is absent.
 */
export async function signaturesOf({ functions = [], events = [] }: { functions?: string[]; events?: string[] }): Promise<Names> {
	const fns = [...new Set(functions.map((h) => h.toLowerCase()).filter((h) => /^0x[0-9a-f]{8}$/.test(h)))]
	const evs = [...new Set(events.map((h) => h.toLowerCase()).filter((h) => /^0x[0-9a-f]{64}$/.test(h)))]
	askFor(
		fns.filter((h) => !asked.has(`f:${h}`)),
		evs.filter((h) => !asked.has(`e:${h}`)),
	)
	const settle = async (kind: 'f' | 'e', list: string[]) => {
		const got = await Promise.all(list.map((h) => asked.get(`${kind}:${h}`)!.catch(() => undefined)))
		return Object.fromEntries(list.flatMap((h, i) => (got[i] ? [[h, got[i]]] : [])))
	}
	const [f, e] = await Promise.all([settle('f', fns), settle('e', evs)])
	return { functions: f, events: e }
}

/** Selectors asked for in the last moment, going out together: a list's rows ask one by one. */
let batch: { selectors: string[]; names: Promise<Names> } | undefined
/** How long a sentence waits for a name before it does without. */
const NAME_WAIT_MS = 3_000

/** A function's signature by its selector ("multicall(bytes[])"), for a sentence: undefined when nobody knows it, or the answer takes too long. */
export function signatureOf(selector: string): Promise<string | undefined> {
	const hash = selector.toLowerCase()
	let answer = asked.get(`f:${hash}`)
	if (!answer) {
		if (!batch) {
			const selectors: string[] = []
			const names = new Promise((go) => setTimeout(go, 30)).then(() => {
				batch = undefined
				return signaturesOf({ functions: selectors })
			})
			batch = { selectors, names }
		}
		batch.selectors.push(hash)
		answer = batch.names.then((names) => names.functions[hash])
	}
	return withTimeout(answer, NAME_WAIT_MS).catch(() => undefined)
}

// --- Decoding ----------------------------------------------------------------------------------------------------------

/** A decoded value as Blockscout gives it: numbers and booleans as strings, arrays and tuples as nested arrays. */
export function plainValue(value: unknown): unknown {
	if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'boolean') return String(value)
	if (Array.isArray(value)) return value.map(plainValue)
	if (value && typeof value === 'object') return Object.values(value).map(plainValue)
	return value
}

/** A parameter's type as a signature writes it: a tuple's components in brackets. */
const typeOf = (p: AbiParameter): string =>
	p.type.startsWith('tuple') ? `(${('components' in p ? p.components : []).map(typeOf).join(',')})${p.type.slice(5)}` : p.type

/** `input` as a call of `fn`, in Blockscout's shape; null when it isn't one (encoding the result again must give it back). */
function decodeWith(fn: AbiFunction, input: Hex): NonNullable<BsTx['decoded_input']> | null {
	try {
		const { args } = decodeFunctionData({ abi: [fn], data: input })
		const again = encodeFunctionData({ abi: [fn], functionName: fn.name, args })
		if (again.toLowerCase() !== input.toLowerCase()) return null
		const values = (args ?? []) as readonly unknown[]
		const parameters: BsParam[] = fn.inputs.map((p, i) => ({ name: p.name ?? '', type: typeOf(p), value: plainValue(values[i]) }))
		const call = `${fn.name}(${fn.inputs.map((p) => (p.name ? `${typeOf(p)} ${p.name}` : typeOf(p))).join(', ')})`
		return { method_call: call, method_id: input.slice(0, 10).toLowerCase(), parameters }
	} catch {
		return null
	}
}

/** `input` decoded with a signature from the database ("multicall(bytes[])"), parameter names empty; null when it doesn't fit. */
export function decodeCall(input: Hex, signature: string): BsTx['decoded_input'] {
	let fn: AbiFunction
	try {
		fn = parseAbiItem(`function ${signature}`) as AbiFunction
	} catch {
		return null
	}
	if (toFunctionSelector(fn).toLowerCase() !== input.slice(0, 10).toLowerCase()) return null
	return decodeWith(fn, input)
}

/** Its overloads (safeTransferFrom) each on their own. */
const STANDARD: readonly AbiFunction[] = STANDARD_ABI

/** `input` as one of the calls every token takes (ERC-20, ERC-721, ERC-1155, wINJ), with parameter names; else null. */
export function decodeStandard(input: Hex): BsTx['decoded_input'] {
	if (input.length < 10) return null
	const selector = input.slice(0, 10).toLowerCase()
	for (const fn of STANDARD) {
		if (toFunctionSelector(fn) !== selector) continue
		const decoded = decodeWith(fn, input)
		if (decoded) return decoded
	}
	return null
}

/** A method's name from a decoded call or a signature: "multicall". */
export const methodName = (call: string) => call.slice(0, call.indexOf('(')) || call
