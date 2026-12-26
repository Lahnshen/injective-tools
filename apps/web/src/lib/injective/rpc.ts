// Small fetch helpers for LCD paths, CosmWasm smart queries and Injective EVM calls, on mainnet's official endpoints
// (config.ts). Plain fetch, no sdk-ts: pages that only read the chain stay free of that library. The public nodes are
// busy at times: a read that hangs is given up, and one that hit a busy node or the network failed is tried again.
import { deadline, timedOut } from '$lib/deadline'
import { ENDPOINTS } from './config'

const TIMEOUT_MS = 12_000
const TRIES = 3
/** Too many requests, or a gateway without its node: the next try may get through. */
const BUSY = [429, 502, 503, 504]

class Transient extends Error {}

/** Runs a read up to three times, and twice at most when it hangs. An abort by the caller ends it at once. */
async function retried<T>(read: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal | null): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await read(deadline(TIMEOUT_MS, signal))
		} catch (err) {
			signal?.throwIfAborted()
			const hung = timedOut(err)
			const again = hung ? attempt < 2 : (err instanceof Transient || err instanceof TypeError) && attempt < TRIES // TypeError: the network failed
			if (!again) throw hung ? new Error('The Injective node took too long to answer.') : err
			await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** (attempt - 1)))
		}
	}
}

/**
 * GET a path on the LCD (like `/cosmos/bank/v1beta1/balances/inj1…`) and decode its JSON. Throws the node's message.
 * `node`: another network's LCD (config.ts, Net.lcd).
 */
export function lcd<T>(path: string, init?: RequestInit, node = ENDPOINTS.lcd): Promise<T> {
	return retried(async (signal) => {
		const res = await fetch(`${node.replace(/\/$/, '')}/${path.replace(/^\//, '')}`, { ...init, signal })
		const body = (await json(res)) as (T & { message?: string }) | undefined
		const message = body?.message ?? `The Injective node answered ${res.status}.`
		if (BUSY.includes(res.status)) throw new Transient(message)
		if (!res.ok || body === undefined) throw new Error(message)
		return body
	}, init?.signal)
}

/** A response's JSON; undefined when it isn't any (a gateway's HTML page). */
const json = (res: Response): Promise<unknown> =>
	res.json().catch((err: unknown) => {
		if (err instanceof SyntaxError) return undefined
		throw err // aborted, or cut off
	})

const base64Json = (value: unknown) => btoa(Array.from(new TextEncoder().encode(JSON.stringify(value)), (b) => String.fromCharCode(b)).join(''))

/** A CosmWasm smart query (`{ config: {} }`…) on a contract, through the LCD; resolves to the contract's JSON answer. */
export async function wasmQuery<T>(contract: string, msg: object, init?: RequestInit): Promise<T> {
	const { data } = await lcd<{ data: T }>(`/cosmwasm/wasm/v1/contract/${contract}/smart/${encodeURIComponent(base64Json(msg))}`, init)
	return data
}

/**
 * A reverted eth_call. The message is the node's ("execution reverted", "execution reverted: <reason>"); `data` is the
 * revert bytes when the node returns them, to decode a contract's custom error (viem's decodeErrorResult).
 */
export class EvmRevert extends Error {
	data?: `0x${string}`
	constructor(message: string, data?: `0x${string}`) {
		super(message)
		this.data = data
	}
}

/**
 * eth_call on Injective EVM (chain 1776) at the latest block; resolves to the returned data. Throws the node's error:
 * an EvmRevert for a revert (never tried again), an Error otherwise. The public RPC sometimes answers "header not found"
 * (a node behind its peers), which is tried again like a gateway error.
 */
export const evmCall = (to: `0x${string}`, data: `0x${string}`, init?: RequestInit): Promise<`0x${string}`> => retried((signal) => evmCallOnce(to, data, { ...init, signal }), init?.signal)

async function evmCallOnce(to: `0x${string}`, data: `0x${string}`, init: RequestInit): Promise<`0x${string}`> {
	const res = await fetch(ENDPOINTS.evmRpc, {
		...init,
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
	})
	const body = (await json(res)) as { result?: `0x${string}`; error?: { message?: string; data?: unknown } } | undefined
	const message = body?.error?.message ?? `Injective EVM RPC answered ${res.status}.`
	// A revert (checked first: never retried): code 3 with the revert bytes as `data`, or "execution reverted" without
	// them (code -32000).
	const revertData = typeof body?.error?.data === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(body.error.data) ? (body.error.data as `0x${string}`) : undefined
	if (body?.error && (revertData || /revert/i.test(message))) throw new EvmRevert(message, revertData)
	if (body?.error?.message && /header not found|timeout|too many requests/i.test(body.error.message)) throw new Transient(body.error.message)
	if (!body && BUSY.includes(res.status)) throw new Transient(message)
	if (!body || body.error || body.result === undefined) throw new Error(message)
	return body.result
}
