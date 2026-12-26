// The NFT feature's upstreams, each with its own cap on requests in flight: Blockscout and the LCD rate-limit per IP
// (and other features share that IP), the EVM RPC sometimes answers "header not found" from a lagging node, and the
// IPFS gateway is slow. Every call retries the transient failures a few times with a growing wait. Metadata URLs come
// from contracts anyone can deploy, so they are fetched only through safefetch.ts (public https hosts only).
import { decodeFunctionResult, encodeFunctionData, type Abi, type Hex } from 'viem'
import { evmRpc, UpstreamError, wasmQuery } from '../http'
import { limiter } from '../limiter'
import { BLOCKSCOUT, IPFS_GATEWAY } from './constants'
import { fetchPublicJson, MAX_DATA_URI } from './safefetch'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const isRateLimit = (err: unknown) => err instanceof UpstreamError && / answered 429/.test(err.message)

const blockscoutSlot = limiter(4)
let blockscoutPausedUntil = 0

/** GET a Blockscout v2 path (e.g. '/tokens/0x…'). Waits out a 429 (the window resets within ~30 s) and retries. */
export function blockscout<T>(path: string): Promise<T> {
	return blockscoutSlot(async () => {
		for (let attempt = 0; ; attempt++) {
			const wait = blockscoutPausedUntil - Date.now()
			if (wait > 0) await sleep(wait)
			const res = await fetch(BLOCKSCOUT + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
			if (res.status === 429 && attempt < 3) {
				// x-ratelimit-reset is the time left in the window, in ms.
				const reset = Number(res.headers.get('x-ratelimit-reset'))
				blockscoutPausedUntil = Date.now() + Math.min(Number.isFinite(reset) && reset > 0 ? reset : 2_000 * 2 ** attempt, 30_000)
				continue
			}
			if (res.status === 404) throw new UpstreamError('Blockscout answered 404', 404)
			if (!res.ok) {
				if (res.status >= 500 && attempt < 2) {
					await sleep(1_000 * (attempt + 1))
					continue
				}
				throw new UpstreamError(`Blockscout answered ${res.status}`)
			}
			return (await res.json()) as T
		}
	})
}

const lcdSlot = limiter(4)

/** A CosmWasm smart query (≤ 4 in flight), retried after a 429. */
export function wasm<T>(contract: string, msg: unknown): Promise<T> {
	return lcdSlot(async () => {
		for (let attempt = 0; ; attempt++) {
			try {
				return await wasmQuery<T>(contract, msg, 15_000)
			} catch (err) {
				if (!isRateLimit(err) || attempt >= 3) throw err
				await sleep(1_500 * 2 ** attempt)
			}
		}
	})
}

const rpcSlot = limiter(6)

/** eth_call of `functionName` on `to`, decoded; retries the RPC's transient errors. */
export function readContract<T>(to: string, abi: Abi, functionName: string, args: unknown[] = []): Promise<T> {
	const data = encodeFunctionData({ abi, functionName, args } as Parameters<typeof encodeFunctionData>[0])
	return rpcSlot(async () => {
		for (let attempt = 0; ; attempt++) {
			try {
				const result = await evmRpc<Hex>('eth_call', [{ to, data }, 'latest'])
				return decodeFunctionResult({ abi, functionName, data: result } as Parameters<typeof decodeFunctionResult>[0]) as T
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err)
				const transient = /header not found|timeout|timed out|fetch failed|answered 5\d\d|answered 429/i.test(message)
				if (!transient || attempt >= 3) throw err
				await sleep(500 * 2 ** attempt)
			}
		}
	})
}

/**
 * An https URL for a media or metadata link: ipfs:// and the old public IPFS gateways become Pinata URLs, https stays as
 * it is, anything else (http:, javascript:, relative paths…) is dropped.
 */
export function ipfsToHttp(url: string | undefined | null): string | undefined {
	if (!url || typeof url !== 'string') return undefined
	const text = url.trim()
	const match = text.match(/^(?:ipfs:\/\/(?:ipfs\/)?|https?:\/\/(?:ipfs\.io|dweb\.link|nftstorage\.link|cloudflare-ipfs\.com|gateway\.pinata\.cloud)\/ipfs\/)(.+)$/i)
	if (match) {
		const [cid, ...rest] = match[1]!.split('/')
		if (!/^[a-z0-9]{10,128}$/i.test(cid!)) return undefined
		const path = rest.map((segment) => encodeURIComponent(safeDecode(segment))).join('/')
		return `${IPFS_GATEWAY}/ipfs/${cid}${path ? `/${path}` : ''}`
	}
	if (!/^https:\/\//i.test(text)) return undefined
	try {
		return new URL(text).href
	} catch {
		return undefined
	}
}

/** The longest data: image passed on: it's kept in memory and sent with every list. */
const MAX_DATA_IMAGE = 8 * 1024

/** An image URL safe to hand to a browser: https (see ipfsToHttp), or a small data:image/… URI. */
export function imageUrl(url: string | undefined | null): string | undefined {
	if (typeof url === 'string' && /^data:image\//i.test(url.trim())) return url.length <= MAX_DATA_IMAGE ? url.trim() : undefined
	return ipfsToHttp(url)
}

function safeDecode(segment: string): string {
	try {
		return decodeURIComponent(segment)
	} catch {
		return segment
	}
}

// Pinata's public gateway rate-limits per IP: a burst (a wallet with hundreds of CW721 tokens) earns 429s for every
// visitor. So few fetches at once, and after a 429 none at all to that host for a minute, instead of hammering it.
// Three at a time per host: more makes Lumera (Talis's metadata host) much slower, and a slow host mustn't hold up the others.
const PER_HOST = 3
const hostSlots = new Map<string, ReturnType<typeof limiter>>()
function metadataSlot(host: string) {
	let slot = hostSlots.get(host)
	if (!slot) hostSlots.set(host, (slot = limiter(PER_HOST)))
	return slot
}
const METADATA_TIMEOUT_MS = 25_000
const COOLDOWN_MS = 60_000
const pausedUntil = new Map<string, number>()

/** The JSON at a token URI: https or ipfs (through Pinata) on a public host, or a data: URI up to 64 KB. */
export function fetchMetadata(uri: string): Promise<Record<string, unknown>> {
	if (/^data:/i.test(uri.trim())) {
		const text = uri.trim()
		if (text.length > MAX_DATA_URI) return Promise.reject(new UpstreamError('data: token URI larger than 64 KB'))
		const comma = text.indexOf(',')
		if (comma < 0) return Promise.reject(new UpstreamError('Invalid data: token URI'))
		const head = text.slice(0, comma)
		const body = text.slice(comma + 1)
		try {
			const json = head.includes(';base64') ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body)
			return Promise.resolve(JSON.parse(json) as Record<string, unknown>)
		} catch {
			return Promise.reject(new UpstreamError('Invalid data: token URI'))
		}
	}
	const url = ipfsToHttp(uri)
	if (!url) return Promise.reject(new UpstreamError(`Unsupported token URI: ${uri.slice(0, 80)}`))
	const host = new URL(url).host
	return metadataSlot(host)(async () => {
		if ((pausedUntil.get(host) ?? 0) > Date.now()) throw new UpstreamError(`${host} is rate-limiting us, try again in a minute`, 503)
		try {
			return await fetchPublicJson<Record<string, unknown>>(url, METADATA_TIMEOUT_MS)
		} catch (err) {
			if (err instanceof UpstreamError && / answered 429/.test(err.message)) {
				if (pausedUntil.size > 1_000) pausedUntil.clear()
				pausedUntil.set(host, Date.now() + COOLDOWN_MS)
			}
			throw err
		}
	})
}
