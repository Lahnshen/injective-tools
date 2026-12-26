// What the Contract tab needs from an ABI, kept pure so it can be tested: the functions to list (Read: view/pure, Write:
// the rest), the text a user types turned into call arguments (with a short reason when it isn't valid), and call
// results and revert data turned into something to show.
import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, getAddress, isAddress, type Abi, type AbiFunction, type AbiParameter, type Hex } from 'viem'
import { bech32Decode } from '$lib/bridge/bech32'
import { wrongChecksum } from '$lib/bridge/eip55'
import { ungroup } from '$lib/format'

/** A function of the ABI as the Contract tab lists it. */
export type ContractFn = {
	fn: AbiFunction
	/** Its name, or its signature when the ABI has several functions of that name. */
	label: string
	/** The canonical signature, `transfer(address,uint256)`: unique within the ABI, so a key. */
	signature: string
	payable: boolean
}

/** An ABI function entry as verified ABIs have it; old compilers wrote `constant`/`payable` instead of stateMutability. */
type RawFunction = Omit<AbiFunction, 'stateMutability' | 'outputs'> & { stateMutability?: AbiFunction['stateMutability']; constant?: boolean; payable?: boolean; outputs?: readonly AbiParameter[] }

/** The type as it appears in a signature: a tuple spelled out as `(address,uint256)`, array suffixes kept. */
export function canonicalType(param: AbiParameter): string {
	if (!param.type.startsWith('tuple')) return param.type
	const components = 'components' in param ? param.components : []
	return `(${components.map(canonicalType).join(',')})${param.type.slice('tuple'.length)}`
}

const signatureOf = (fn: AbiFunction) => `${fn.name}(${fn.inputs.map(canonicalType).join(',')})`

/** The ABI's functions, in its own order: 'read' the view and pure ones, 'write' the ones that change state. */
export function contractFunctions(abi: Abi | readonly unknown[], kind: 'read' | 'write'): ContractFn[] {
	const fns = (abi as readonly { type?: string }[])
		.filter((item): item is RawFunction => item?.type === 'function')
		.map((raw): AbiFunction => ({
			...raw,
			inputs: raw.inputs ?? [],
			outputs: raw.outputs ?? [],
			stateMutability: raw.stateMutability ?? (raw.constant ? 'view' : raw.payable ? 'payable' : 'nonpayable'),
		}))
	const counts = new Map<string, number>()
	for (const fn of fns) counts.set(fn.name, (counts.get(fn.name) ?? 0) + 1)
	return fns
		.filter((fn) => (fn.stateMutability === 'view' || fn.stateMutability === 'pure') === (kind === 'read'))
		.map((fn) => {
			const signature = signatureOf(fn)
			return { fn, signature, label: counts.get(fn.name)! > 1 ? signature : fn.name, payable: fn.stateMutability === 'payable' }
		})
}

// ——— Inputs ———

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string }

const ok = (value: unknown): Parsed => ({ ok: true, value })
const fail = (error: string): Parsed => ({ ok: false, error })

/** The element type of an array type (`uint256[3]` → `uint256`, 3), undefined for any other type. */
function arrayOf(param: AbiParameter): { element: AbiParameter; length?: number } | undefined {
	const match = param.type.match(/^(.*)\[(\d*)\]$/)
	if (!match) return
	return { element: { ...param, type: match[1]! }, length: match[2] ? Number(match[2]) : undefined }
}

/** True for the types typed as JSON (arrays and tuples). */
export const isJsonType = (param: AbiParameter) => param.type.endsWith(']') || param.type === 'tuple'

/** A short hint of what to type, for the input's placeholder. */
export function placeholderOf(param: AbiParameter): string {
	const { type } = param
	if (type === 'address') return '0x… or inj1…'
	if (/^u?int\d*$/.test(type)) return type.startsWith('u') ? '0' : '-1'
	if (type === 'bytes') return '0x…'
	if (/^bytes\d+$/.test(type)) return `0x… (${type.slice(5)} bytes)`
	if (type === 'string') return 'text'
	if (type === 'tuple') return `[${('components' in param ? param.components : []).map(canonicalType).join(', ')}]`
	if (isJsonType(param)) return `[${canonicalType(arrayOf(param)!.element)}, …]`
	return type
}

/**
 * The argument a user typed for one input, ready for viem's encodeFunctionData: a bigint for integers, a checksummed
 * address, a boolean, a hex string for bytes, nested arrays (and arrays/objects for tuples) for JSON types. Text left
 * empty is an error ("Required") except for a string, where it means "".
 */
export function parseArg(param: AbiParameter, text: string): Parsed {
	if (!isJsonType(param)) return parseScalar(param, text)
	if (!text.trim()) return fail('Required')
	const json = parseJsonLoose(text)
	if (json === undefined) return fail(param.type === 'tuple' ? 'Expected [a, b, …]' : 'Expected a JSON array')
	return parseValue(param, json)
}

/** JSON, or JSON with its bare values unquoted (`[0xabc…, 12]`, as people type them). Undefined if neither parses. */
function parseJsonLoose(text: string): unknown {
	try {
		return JSON.parse(text)
	} catch {
		// Quote every bare token (an address, a number, true) that sits between brackets, commas, braces and colons.
		const quoted = text.replace(/("(?:[^"\\]|\\.)*")|([^\s[\]{},:"]+)/g, (_, string?: string, bare?: string) => string ?? JSON.stringify(bare))
		try {
			return JSON.parse(quoted)
		} catch {
			return undefined
		}
	}
}

/** A value inside a JSON argument (an array item, a tuple field), checked against its type. */
function parseValue(param: AbiParameter, value: unknown): Parsed {
	const array = arrayOf(param)
	if (array) {
		if (!Array.isArray(value)) return fail('Expected an array')
		if (array.length !== undefined && value.length !== array.length) return fail(`Expected ${array.length} items`)
		const out: unknown[] = []
		for (const [i, item] of value.entries()) {
			const parsed = parseValue(array.element, item)
			if (!parsed.ok) return fail(`[${i}]: ${parsed.error}`)
			out.push(parsed.value)
		}
		return ok(out)
	}
	if (param.type === 'tuple') {
		const components = 'components' in param ? param.components : []
		const named = value !== null && typeof value === 'object' && !Array.isArray(value)
		if (!named && !Array.isArray(value)) return fail('Expected [a, b, …]')
		if (Array.isArray(value) && value.length !== components.length) return fail(`Expected ${components.length} fields`)
		const out: unknown[] = []
		for (const [i, component] of components.entries()) {
			const item = named ? (value as Record<string, unknown>)[component.name ?? ''] : (value as unknown[])[i]
			const parsed = item === undefined ? fail('Required') : parseValue(component, item)
			if (!parsed.ok) return fail(`${component.name || `#${i}`}: ${parsed.error}`)
			out.push(parsed.value)
		}
		// viem takes a tuple as an object keyed by its fields when they all have names, else as an array.
		return ok(components.every((c) => c.name) ? Object.fromEntries(components.map((c, i) => [c.name!, out[i]])) : out)
	}
	if (typeof value === 'number') {
		// JSON numbers above 2^53 have already lost digits: those must come quoted.
		if (!Number.isSafeInteger(value)) return fail('Quote large numbers')
		return parseScalar(param, String(value))
	}
	if (typeof value === 'boolean') return parseScalar(param, String(value))
	if (typeof value === 'string') return parseScalar(param, value)
	return fail(`Expected ${param.type}`)
}

function parseScalar(param: AbiParameter, text: string): Parsed {
	const { type } = param
	if (type === 'string') return ok(text)
	const t = text.trim()
	if (!t) return fail('Required')
	if (type === 'address') return parseAddressArg(t)
	if (type === 'bool') {
		if (/^(true|1)$/i.test(t)) return ok(true)
		if (/^(false|0)$/i.test(t)) return ok(false)
		return fail('true or false')
	}
	const int = type.match(/^(u?)int(\d*)$/)
	if (int) return parseInteger(t, !int[1], Number(int[2] || 256), type)
	if (type === 'bytes') return /^0x(?:[0-9a-fA-F]{2})*$/.test(t) ? ok(t.toLowerCase()) : fail('Expected 0x + hex bytes')
	const bytes = type.match(/^bytes(\d+)$/)
	if (bytes) {
		const n = Number(bytes[1])
		return new RegExp(`^0x[0-9a-fA-F]{${2 * n}}$`).test(t) ? ok(t.toLowerCase()) : fail(`Expected 0x + ${2 * n} hex digits`)
	}
	return fail(`Unsupported type ${type}`)
}

/** An address as 0x… (any case; a mixed-case one must have a valid checksum) or as Injective's inj1… form. */
function parseAddressArg(text: string): Parsed {
	if (/^inj1/i.test(text)) {
		const decoded = bech32Decode(text.toLowerCase())
		if (decoded?.prefix !== 'inj' || decoded.bytes.length !== 20) return fail('Not an address')
		return ok(getAddress(`0x${Array.from(decoded.bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`))
	}
	if (!/^0x[0-9a-fA-F]{40}$/.test(text)) return fail('Not an address')
	return wrongChecksum(text) ? fail('Wrong checksum') : ok(getAddress(text))
}

/**
 * A whole number for intN/uintN: decimal ("1,000", "1_000" and "1 000" allowed), 0x hex, or exponent notation that comes
 * out whole (`1.5e18`), within the type's range.
 */
function parseInteger(text: string, signed: boolean, bits: number, type: string): Parsed {
	const t = ungroup(text.replace(/[_\s]/g, ''))
	let value: bigint
	if (/^-?\d+$/.test(t) || /^0x[0-9a-fA-F]+$/i.test(t)) value = BigInt(t)
	else {
		const exp = t.match(/^(-?)(\d*)(?:\.(\d*))?e(\d+)$/i)
		if (!exp || !(exp[2] || exp[3])) return fail('Not a whole number')
		const [, sign, whole = '', frac = '', power] = exp
		const shift = Number(power)
		if (frac.replace(/0+$/, '').length > shift) return fail('Not a whole number')
		value = BigInt(`${sign}${whole}${frac.padEnd(shift, '0').slice(0, shift)}`)
	}
	const min = signed ? -(1n << BigInt(bits - 1)) : 0n
	const max = signed ? (1n << BigInt(bits - 1)) - 1n : (1n << BigInt(bits)) - 1n
	if (value < min || value > max) return fail(value < 0n && !signed ? 'Must not be negative' : `Out of range for ${type}`)
	return ok(value)
}

// ——— Calls ———

export const encodeCall = (fn: AbiFunction, args: readonly unknown[]): Hex => encodeFunctionData({ abi: [fn], functionName: fn.name, args })

/** Each output of a call, decoded and ready to show; [] for a function that returns nothing. */
export function decodeOutputs(fn: AbiFunction, data: Hex): Output[] {
	if (!fn.outputs.length) return []
	const decoded = decodeFunctionResult({ abi: [fn], functionName: fn.name, data }) as unknown
	// viem returns the value itself for one output, an array of them for several.
	const values = fn.outputs.length === 1 ? [decoded] : (decoded as unknown[])
	return fn.outputs.map((param, i) => ({ name: param.name ?? '', type: canonicalType(param), shown: formatValue(param, values[i]) }))
}

// ——— Values ———

/** A value as the UI shows it: an address (a link), a number (exact, with separators), text, hex, or compact JSON. */
export type Shown = { kind: 'address'; value: Hex } | { kind: 'number' | 'text' | 'hex' | 'json'; text: string }

export type Output = { name: string; type: string; shown: Shown }

/** One value of an ABI type, decoded by viem (bigints) or by Blockscout (numbers as strings). */
export function formatValue(param: AbiParameter, value: unknown): Shown {
	const { type } = param
	if (isJsonType(param)) return { kind: 'json', text: compactJson(value) }
	if (type === 'address' && typeof value === 'string' && isAddress(value, { strict: false })) return { kind: 'address', value: getAddress(value) }
	if (/^u?int\d*$/.test(type) && (typeof value === 'bigint' || (typeof value === 'string' && /^-?\d+$/.test(value)) || Number.isSafeInteger(value)))
		return { kind: 'number', text: withSeparators(BigInt(value as bigint | string | number)) }
	if (type.startsWith('bytes') && typeof value === 'string') return { kind: 'hex', text: value }
	if (typeof value === 'string') return { kind: 'text', text: value }
	if (typeof value === 'boolean') return { kind: 'text', text: String(value) }
	return { kind: 'json', text: compactJson(value) }
}

/** 1234567 → "1,234,567", exactly (no float on the way). */
export function withSeparators(value: bigint): string {
	const negative = value < 0n
	const digits = (negative ? -value : value).toString()
	return `${negative ? '-' : ''}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/** JSON on one line, with bigints as bare numbers (JSON.stringify can't write them); it can be pasted back as an input. */
export function compactJson(value: unknown): string {
	if (typeof value === 'bigint') return value.toString()
	if (Array.isArray(value)) return `[${value.map(compactJson).join(', ')}]`
	if (value !== null && typeof value === 'object') return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${compactJson(v)}`).join(', ')}}`
	return JSON.stringify(value) ?? String(value)
}

// ——— Reverts ———

/** Solidity's panic codes (Panic(uint256)), by what went wrong. */
const PANICS: Record<number, string> = {
	0x01: 'assertion failed',
	0x11: 'arithmetic overflow',
	0x12: 'division by zero',
	0x21: 'invalid enum value',
	0x22: 'bad storage encoding',
	0x31: 'pop on an empty array',
	0x32: 'index out of bounds',
	0x41: 'out of memory',
	0x51: 'uninitialized function',
}

/**
 * Why a call reverted: the contract's reason string, its custom error decoded with the ABI (`InsufficientBalance(…)`),
 * a panic in words, else the node's message without the "execution reverted" prefix.
 */
export function revertReason(abi: Abi | readonly unknown[], err: { message: string; data?: Hex }): string {
	if (err.data && err.data.length >= 10) {
		try {
			const { errorName, args, abiItem } = decodeErrorResult({ abi: abi as Abi, data: err.data })
			const values = (args ?? []) as unknown[]
			if (errorName === 'Error') return String(values[0] || 'Reverted without a reason')
			if (errorName === 'Panic') {
				const code = Number(values[0])
				return `Panic 0x${code.toString(16).padStart(2, '0')}${PANICS[code] ? ` (${PANICS[code]})` : ''}`
			}
			const inputs: readonly AbiParameter[] = 'inputs' in abiItem ? abiItem.inputs : []
			const shown = values.map((v, i) => {
				const s = formatValue(inputs[i] ?? { type: 'string' }, v)
				return s.kind === 'address' ? s.value : s.text
			})
			return `${errorName}(${shown.join(', ')})`
		} catch {
			return `Reverted with error ${err.data.slice(0, 10)}`
		}
	}
	const reason = err.message.replace(/^execution reverted:?\s*/i, '').trim()
	return reason && !/^execution reverted$/i.test(err.message.trim()) ? reason : 'Reverted without a reason'
}
