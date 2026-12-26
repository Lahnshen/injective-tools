// Why a reverted EVM transaction failed, in words. Blockscout rarely has the revert data on Injective; the Cosmos
// transaction's error log always does (`{"vm_error":…,"reason":…,"ret":"<base64 revert data>"}`), so it is read too.
import { bytesToHex, decodeErrorResult, type Hex } from 'viem'

// Solidity's panic codes (0x11: checked arithmetic…), worded short.
const PANICS: Record<number, string> = {
	0x01: 'assertion failed',
	0x11: 'arithmetic overflow or underflow',
	0x12: 'division or modulo by zero',
	0x21: 'invalid enum value',
	0x22: 'invalid storage byte array',
	0x31: 'pop on an empty array',
	0x32: 'array index out of bounds',
	0x41: 'out of memory',
	0x51: 'call to an uninitialized function',
}

const isHex = (v: unknown): v is Hex => typeof v === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(v)

/** Revert data in words: Error(string)'s message, Panic(uint256)'s meaning, else the custom error's selector. */
function decodeRevert(data: Hex): string | undefined {
	if (data.length < 10) return
	try {
		// viem knows Error(string) and Panic(uint256) without an ABI.
		const { errorName, args } = decodeErrorResult({ abi: [], data })
		const [arg] = args ?? []
		if (errorName === 'Error' && typeof arg === 'string') return arg
		if (errorName === 'Panic' && typeof arg === 'bigint') return `Panic 0x${arg.toString(16).padStart(2, '0')}: ${PANICS[Number(arg)] ?? 'unknown code'}`
	} catch {
		// Not a standard error: a contract's own, named below by its selector.
	}
	return `Custom error ${data.slice(0, 10)}`
}

/** An error Blockscout decoded: Error(string)'s message, else the call with its values ("InsufficientBalance(10, 20)"). */
function decodedCall(method: string, parameters: unknown): string {
	const args = Array.isArray(parameters) ? parameters.map((p) => JSON.stringify((p as { value?: unknown }).value).replace(/^"|"$/g, '')) : []
	const name = method.split('(')[0]
	return name === 'Error' && args.length === 1 ? args[0] : `${name}(${args.join(', ')})`
}

/** The EVM error in a Cosmos transaction's error log ("failed to execute message; message index: 0: {…}"). */
function fromCosmosLog(log: string): string | undefined {
	const json = log.slice(log.indexOf('{'))
	let parsed: { reason?: unknown; vm_error?: unknown; ret?: unknown }
	try {
		parsed = JSON.parse(json)
	} catch {
		return log.trim() || undefined
	}
	if (typeof parsed.reason === 'string' && parsed.reason) return parsed.reason
	if (typeof parsed.ret === 'string' && parsed.ret) {
		const bytes = Uint8Array.from(atob(parsed.ret), (c) => c.charCodeAt(0))
		const decoded = decodeRevert(bytesToHex(bytes))
		if (decoded) return decoded
	}
	return typeof parsed.vm_error === 'string' && parsed.vm_error ? parsed.vm_error : undefined
}

/**
 * The reason, from the best source there is: Blockscout's revert_reason (a string, a decoded custom error, or raw
 * data), else the Cosmos error log, else Blockscout's result ("out of gas"…). Undefined while none says anything.
 */
export function revertReason(blockscout: unknown, result: string | undefined, cosmosLog: string | undefined): string | undefined {
	if (typeof blockscout === 'string' && blockscout) return blockscout
	const b = blockscout && typeof blockscout === 'object' ? (blockscout as { method_call?: unknown; parameters?: unknown; raw?: unknown }) : undefined
	if (typeof b?.method_call === 'string') return decodedCall(b.method_call, b.parameters)
	const raw = isHex(b?.raw) ? decodeRevert(b.raw) : undefined
	if (raw) return raw
	const cosmos = cosmosLog ? fromCosmosLog(cosmosLog) : undefined
	if (cosmos) return cosmos
	// "awaiting_internal_transactions": Blockscout hasn't traced it yet, which says nothing.
	return result && result !== 'success' && !result.startsWith('awaiting') ? result : undefined
}
