// Upstream HTTP and chain reads. Every upstream call has a timeout; errors carry the upstream's message.
// Reads are retried on rate limits and gateway errors, and LCD calls are paced (see lcdPace below).
import { EVM_RPC, LCD } from '../config'

export class UpstreamError extends Error {
	constructor(message: string, readonly status = 502) {
		super(message)
	}
}

/** Paces calls so that a burst waits its turn instead of tripping the upstream's per-IP limit. */
class Pace {
	private next = 0
	constructor(private readonly perSecond: number, private readonly burst: number, private readonly maxWaitMs: number) {}

	async take(host: string) {
		const now = Date.now()
		const gap = 1000 / this.perSecond
		// `next` is when the next call may go; idle time builds up a burst allowance of at most `burst` calls.
		this.next = Math.max(this.next, now - this.burst * gap)
		const wait = this.next - now
		if (wait > this.maxWaitMs) throw new UpstreamError(`${host} is busy, try again in a few seconds`, 503)
		this.next += gap
		if (wait > 0) await Bun.sleep(wait)
	}
}

// The official LCD allows about 1,200 requests a minute per IP, and every user of this server shares its IP.
// 15/s keeps a quarter of that free for retries and other tools on the same machine.
const LCD_HOST = new URL(LCD).host
const lcdPace = new Pace(15, 30, 10_000)

const RETRY_STATUS = new Set([429, 502, 503, 504])
const RETRIES = 2

async function request<T>(url: string, init: RequestInit, timeoutMs: number, retries: number): Promise<T> {
	const host = new URL(url).host
	for (let attempt = 0; ; attempt++) {
		if (host === LCD_HOST) await lcdPace.take(host)
		let res: Response
		try {
			res = await fetch(url, { ...init, headers: { accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(timeoutMs) })
		} catch (err) {
			// Timeouts and dropped connections: worth one more try for a read, otherwise report the host.
			if (attempt < retries) {
				await Bun.sleep(backoff(attempt))
				continue
			}
			const why = err instanceof Error && err.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000} s` : 'could not be reached'
			throw new UpstreamError(`${host} ${why}`, 504)
		}
		if (res.ok) {
			try {
				return (await res.json()) as T
			} catch {
				throw new UpstreamError(`${host} answered something that isn't JSON`)
			}
		}
		const text = await res.text().catch(() => '')
		if (attempt < retries && RETRY_STATUS.has(res.status)) {
			await Bun.sleep(retryAfter(res) ?? backoff(attempt))
			continue
		}
		throw new UpstreamError(`${host} answered ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
	}
}

/** 400 ms, 800 ms… with jitter so parallel retries don't line up. */
const backoff = (attempt: number) => 400 * 2 ** attempt + Math.random() * 200

/** The upstream's Retry-After in ms, capped at 3 s (callers are waiting on us). */
function retryAfter(res: Response): number | undefined {
	const secs = Number(res.headers.get('retry-after'))
	return Number.isFinite(secs) && secs > 0 ? Math.min(secs * 1000, 3_000) : undefined
}

/** A JSON request; GETs are retried on 429/502/503/504 and network errors, other methods are sent once. */
export const getJson = <T>(url: string, init: RequestInit = {}, timeoutMs = 15_000) =>
	request<T>(url, init, timeoutMs, (init.method ?? 'GET').toUpperCase() === 'GET' ? RETRIES : 0)

export const postJson = <T>(url: string, body: unknown, init: RequestInit = {}, timeoutMs = 15_000) =>
	getJson<T>(url, { ...init, method: 'POST', headers: { 'content-type': 'application/json', ...init.headers }, body: JSON.stringify(body) }, timeoutMs)

/** GET on the Injective LCD, e.g. lcd('/cosmos/bank/v1beta1/balances/inj1…'). */
export const lcd = <T>(path: string, timeoutMs?: number) => getJson<T>(LCD + path, {}, timeoutMs)

/** A CosmWasm smart query through the LCD; returns the `data` field. */
export async function wasmQuery<T>(contract: string, msg: unknown, timeoutMs?: number): Promise<T> {
	const q = Buffer.from(JSON.stringify(msg)).toString('base64')
	const res = await lcd<{ data: T }>(`/cosmwasm/wasm/v1/contract/${contract}/smart/${encodeURIComponent(q)}`, timeoutMs)
	return res.data
}

let rpcId = 1
/** A JSON-RPC read on Injective EVM (eth_call, eth_getBalance…). Retried like a GET: these calls have no side effects. */
export async function evmRpc<T>(method: string, params: unknown[]): Promise<T> {
	const body = JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params })
	const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body }
	const res = await request<{ result?: T; error?: { message: string } }>(EVM_RPC, init, 15_000, RETRIES)
	if (res.error) throw new UpstreamError(`EVM RPC: ${res.error.message}`)
	return res.result as T
}
