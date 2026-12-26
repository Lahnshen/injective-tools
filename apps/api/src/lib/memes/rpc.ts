// Batched reads on Injective EVM's official RPC: JSON-RPC batches of at most 50 calls, at most 6 requests in flight from
// this server, 4 of them for scans in the background: a scan never floods the node, and never holds up a visitor.
// Contract reads go through Multicall3: the node runs the calls of a batch one after another (~70 ms each), while one
// aggregate3 eth_call runs 200 views in ~0.4 s.
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Abi } from 'viem'
import { EVM_RPC } from '../../config'
import { UpstreamError } from '../http'
import type { Hex } from './types'

const MAX_BATCH = 50
/** aggregate3 eth_calls per JSON-RPC batch: few, so the requests in flight share the work. */
const MAX_MULTICALL_BATCH = 3
const MAX_IN_FLIGHT = 6
const MAX_BACKGROUND = 4
/** Multicall3 (verified on Injective EVM: docs/research/injective-tokens.md). */
const MULTICALL3: Hex = '0xcA11bde05977b3631167028862bE2a173976CA11'
const CALLS_PER_MULTICALL = 200
const multicallAbi = parseAbi([
	'struct Call3 { address target; bool allowFailure; bytes callData; }',
	'struct Result { bool success; bytes returnData; }',
	'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
])
const TIMEOUT_MS = 30_000

const inFlight = { fg: 0, bg: 0 }
// Requests a user waits for go before background scans.
const waiting = { fg: [] as (() => void)[], bg: [] as (() => void)[] }

/** Starts what may start now: a user's request while fewer than MAX_IN_FLIGHT run, a scan's also below MAX_BACKGROUND. */
function pump() {
	while (inFlight.fg + inFlight.bg < MAX_IN_FLIGHT) {
		const kind = waiting.fg.length ? 'fg' : inFlight.bg < MAX_BACKGROUND && waiting.bg.length ? 'bg' : undefined
		if (!kind) return
		inFlight[kind]++
		waiting[kind].shift()!()
	}
}

/** Runs `fn` when its turn comes. */
async function slot<T>(fn: () => Promise<T>, background: boolean): Promise<T> {
	const kind = background ? 'bg' : 'fg'
	await new Promise<void>((resolve) => {
		waiting[kind].push(resolve)
		pump()
	})
	try {
		return await fn()
	} finally {
		inFlight[kind]--
		pump()
	}
}

type Req = { method: string; params: unknown[] }
type Res = { id: number; result?: unknown; error?: { message: string } }

let nextId = 1

async function postBatch(reqs: Req[]): Promise<Res[]> {
	const body = reqs.map((r) => ({ jsonrpc: '2.0', id: nextId++, method: r.method, params: r.params }))
	for (let attempt = 1; ; attempt++) {
		try {
			const res = await fetch(EVM_RPC, {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			})
			if (!res.ok) throw new UpstreamError(`EVM RPC answered ${res.status}`)
			const out = (await res.json()) as Res[] | Res
			const list = Array.isArray(out) ? out : [out]
			// Answers may come in any order: match them to requests by id.
			const byId = new Map(list.map((r) => [r.id, r]))
			return body.map((b) => byId.get(b.id) ?? { id: b.id, error: { message: 'no answer in batch' } })
		} catch (err) {
			if (attempt >= 2) throw err instanceof UpstreamError ? err : new UpstreamError(`EVM RPC: ${err instanceof Error ? err.message : err}`)
			await new Promise((r) => setTimeout(r, 600))
		}
	}
}

export type Opts = { background?: boolean; batchSize?: number }

/** A node behind the others ("header not found"), overloaded or rate limiting: worth asking again. A revert never is. */
const TRANSIENT = /header not found|timeout|timed out|too many requests|rate limit|busy|unavailable|no answer in batch/i
const RETRIES = 2

/**
 * Sends `reqs` in batches; each entry resolves to its result, or an Error for that call alone. Calls that failed for a
 * transient reason (an error inside an otherwise fine batch answer) are sent again, up to twice.
 */
export async function rpcMany<T = unknown>(reqs: Req[], opts: Opts = {}): Promise<(T | Error)[]> {
	const size = opts.batchSize ?? MAX_BATCH
	const out: (T | Error)[] = new Array(reqs.length)
	let todo = reqs.map((_, i) => i)
	for (let attempt = 0; todo.length; attempt++) {
		const chunks: number[][] = []
		for (let i = 0; i < todo.length; i += size) chunks.push(todo.slice(i, i + size))
		const answers = await Promise.all(chunks.map((c) => slot(() => postBatch(c.map((i) => reqs[i])), !!opts.background)))
		const again: number[] = []
		chunks.forEach((c, k) =>
			c.forEach((i, j) => {
				const r = answers[k][j]
				if (r.error && TRANSIENT.test(r.error.message) && attempt < RETRIES) again.push(i)
				out[i] = r.error ? new Error(r.error.message) : (r.result as T)
			}),
		)
		todo = again
		if (todo.length) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)))
	}
	return out
}

/** One call, through the same limits. Throws on error. */
export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
	const [r] = await rpcMany<T>([{ method, params }])
	if (r instanceof Error) throw new UpstreamError(`EVM RPC ${method}: ${r.message}`)
	return r
}

export type Call = { to: Hex; abi: Abi; functionName: string; args?: readonly unknown[] }

export type ReadOpts = Opts & {
	/** Calls per aggregate3 (default 200). The node refuses answers over 512,000 bytes: 2,000 ownerOf is the most. */
	perMulticall?: number
	/** Throw when a multicall itself failed, so that `undefined` only ever means "this call reverted". */
	strict?: boolean
}

/** Each call at the latest block (through Multicall3), decoded; undefined for a call that reverted or failed. */
export async function readMany(calls: Call[], opts: ReadOpts = {}): Promise<unknown[]> {
	const { perMulticall = CALLS_PER_MULTICALL, strict = false, ...rest } = opts
	const encoded = calls.map((c) => ({ target: c.to, allowFailure: true, callData: encodeFunctionData({ abi: c.abi, functionName: c.functionName, args: c.args } as never) }))
	const reqs: Req[] = []
	for (let i = 0; i < encoded.length; i += perMulticall)
		reqs.push({ method: 'eth_call', params: [{ to: MULTICALL3, data: encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3', args: [encoded.slice(i, i + perMulticall)] }) }, 'latest'] })
	// A big multicall takes about a second: one per JSON-RPC batch, so a visitor's read never waits long for its turn.
	const raw = await rpcMany<Hex>(reqs, { ...rest, batchSize: perMulticall > CALLS_PER_MULTICALL ? 1 : MAX_MULTICALL_BATCH })
	type Result = { success: boolean; returnData: Hex } | undefined
	const results = raw.flatMap((r, k): Result[] => {
		const n = Math.min(perMulticall, encoded.length - k * perMulticall)
		if (r instanceof Error || !r || r === '0x') {
			if (strict) throw new UpstreamError(`EVM RPC multicall: ${r instanceof Error ? r.message : 'empty answer'}`)
			return Array<Result>(n).fill(undefined)
		}
		return [...decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3', data: r })]
	})
	return results.map((r, i) => {
		if (!r?.success || r.returnData === '0x') return undefined
		try {
			return decodeFunctionResult({ abi: calls[i].abi, functionName: calls[i].functionName, data: r.returnData } as never)
		} catch {
			return undefined
		}
	})
}

export const blockNumber = async () => Number(BigInt(await rpc<Hex>('eth_blockNumber', [])))
