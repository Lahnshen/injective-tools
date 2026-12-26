// Fetching URLs that come from NFT metadata, i.e. from anyone who deploys a contract. Such a URL must never make this
// server reach a private network (cloud metadata at 169.254.169.254, localhost, a 10.x service): only https to public
// hosts, every redirect hop re-checked, and small bodies read under a deadline.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { UpstreamError } from '../http'

/** The most a metadata JSON may weigh. */
const MAX_BODY_BYTES = 256 * 1024
/** The longest data: token URI accepted. */
export const MAX_DATA_URI = 64 * 1024
const MAX_REDIRECTS = 3

/** IPv4 ranges a metadata fetch must not reach: [first octets as a number, prefix length]. */
const PRIVATE_V4: [number, number][] = [
	[0x00000000, 8], // 0.0.0.0/8 "this network"
	[0x0a000000, 8], // 10/8
	[0x64400000, 10], // 100.64/10 shared / CGNAT
	[0x7f000000, 8], // 127/8 loopback
	[0xa9fe0000, 16], // 169.254/16 link-local (cloud metadata)
	[0xac100000, 12], // 172.16/12
	[0xc0000000, 24], // 192.0.0/24 IETF protocol assignments
	[0xc0a80000, 16], // 192.168/16
	[0xc6120000, 15], // 198.18/15 benchmarking
	[0xe0000000, 4], // 224/4 multicast
	[0xf0000000, 4], // 240/4 reserved, broadcast
]

function v4Number(ip: string): number | undefined {
	const parts = ip.split('.')
	if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return undefined
	return parts.reduce((n, p) => n * 256 + Number(p), 0)
}

const privateV4 = (n: number) => PRIVATE_V4.some(([base, bits]) => n >>> (32 - bits) === base >>> (32 - bits))

/** The 16 bytes of an IPv6 address (with an optional trailing dotted IPv4), or undefined. */
function v6Bytes(ip: string): number[] | undefined {
	let text = ip.replace(/%.*$/, '') // zone id
	const words: number[] = []
	const dotted = text.match(/(\d+\.\d+\.\d+\.\d+)$/)
	if (dotted) {
		const n = v4Number(dotted[1]!)
		if (n === undefined) return undefined
		text = `${text.slice(0, -dotted[1]!.length)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`
	}
	const halves = text.split('::')
	if (halves.length > 2) return undefined
	const parse = (s: string) => (s ? s.split(':').map((w) => (/^[0-9a-f]{1,4}$/i.test(w) ? parseInt(w, 16) : NaN)) : [])
	const head = parse(halves[0]!)
	const tail = halves.length === 2 ? parse(halves[1]!) : []
	const fill = 8 - head.length - tail.length
	if (halves.length === 2 ? fill < 0 : fill !== 0) return undefined
	words.push(...head, ...Array<number>(Math.max(fill, 0)).fill(0), ...tail)
	if (words.length !== 8 || words.some((w) => !Number.isInteger(w))) return undefined
	return words.flatMap((w) => [w >> 8, w & 0xff])
}

/** True for any address this server must not fetch from: private, loopback, link-local, CGNAT, multicast… */
function isPrivateIp(ip: string): boolean {
	const v4 = v4Number(ip)
	if (v4 !== undefined) return privateV4(v4)
	const b = v6Bytes(ip)
	if (!b) return true // not an address we understand: refuse
	const zeroUpTo = (n: number) => b.slice(0, n).every((x) => x === 0)
	const embeddedV4 = () => ((b[12]! << 24) | (b[13]! << 16) | (b[14]! << 8) | b[15]!) >>> 0
	if (zeroUpTo(15) && (b[15] === 0 || b[15] === 1)) return true // :: and ::1
	if (zeroUpTo(10) && b[10] === 0xff && b[11] === 0xff) return privateV4(embeddedV4()) // ::ffff:a.b.c.d (mapped)
	if (zeroUpTo(12)) return privateV4(embeddedV4()) // ::a.b.c.d (compatible, deprecated)
	if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) return privateV4(embeddedV4()) // 64:ff9b::/96 NAT64
	if ((b[0]! & 0xfe) === 0xfc) return true // fc00::/7 unique local
	if (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80) return true // fe80::/10 link-local
	if (b[0] === 0xff) return true // ff00::/8 multicast
	return false
}

/**
 * Throws unless `url` is https on a public host: no IP literals, and every address the name resolves to is public.
 * (A name that resolves differently a moment later could still slip through; the hop and size limits bound that.)
 */
async function assertPublicHttps(url: URL): Promise<void> {
	if (url.protocol !== 'https:') throw new UpstreamError(`Refused a non-https URL (${url.protocol})`, 400)
	if (url.username || url.password) throw new UpstreamError('Refused a URL with credentials', 400)
	const host = url.hostname.replace(/^\[|\]$/g, '')
	if (isIP(host) || /^[\d.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) throw new UpstreamError('Refused an IP address host', 400)
	if (url.port && url.port !== '443') throw new UpstreamError('Refused a non-standard port', 400)
	let addresses: { address: string }[]
	try {
		addresses = await lookup(host, { all: true, verbatim: true })
	} catch {
		throw new UpstreamError(`${host} could not be resolved`, 502)
	}
	if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) throw new UpstreamError(`Refused ${host}: it points to a private address`, 400)
}

/**
 * Reads at most `max` bytes of a body before `signal` fires; throws past either, so a huge, endless or trickling body
 * can't hold memory or a slot.
 */
async function readCapped(res: Response, max: number, signal: AbortSignal): Promise<string> {
	const length = Number(res.headers.get('content-length'))
	if (Number.isFinite(length) && length > max) throw new UpstreamError(`Metadata too large (${length} bytes)`, 502)
	const reader = res.body?.getReader()
	if (!reader) return ''
	const aborted = new Promise<never>((_, reject) => {
		const fail = () => reject(new DOMException('The body took too long', 'TimeoutError'))
		if (signal.aborted) fail()
		else signal.addEventListener('abort', fail, { once: true })
	})
	const chunks: Uint8Array[] = []
	let size = 0
	try {
		for (;;) {
			const { done, value } = await Promise.race([reader.read(), aborted])
			if (done) break
			size += value.byteLength
			if (size > max) throw new UpstreamError(`Metadata larger than ${max / 1024} KB`, 502)
			chunks.push(value)
		}
	} catch (err) {
		await reader.cancel().catch(() => {})
		throw err
	}
	return new TextDecoder().decode(Buffer.concat(chunks))
}

/**
 * GET a JSON document from a public https URL. Redirects are followed by hand (at most 3), each hop checked like the
 * first; the body is capped at 256 KB; `timeoutMs` bounds the whole exchange, slow bodies included.
 */
export async function fetchPublicJson<T>(raw: string, timeoutMs: number): Promise<T> {
	const signal = AbortSignal.timeout(timeoutMs)
	let url: URL
	try {
		url = new URL(raw)
	} catch {
		throw new UpstreamError('Invalid URL', 400)
	}
	try {
		for (let hop = 0; ; hop++) {
			await assertPublicHttps(url)
			const res = await fetch(url, { redirect: 'manual', signal, headers: { accept: 'application/json' } })
			if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
				await res.body?.cancel().catch(() => {})
				if (hop >= MAX_REDIRECTS) throw new UpstreamError('Too many redirects', 502)
				url = new URL(res.headers.get('location')!, url)
				continue
			}
			if (!res.ok) {
				await res.body?.cancel().catch(() => {})
				throw new UpstreamError(`${url.host} answered ${res.status}`, 502)
			}
			return JSON.parse(await readCapped(res, MAX_BODY_BYTES, signal)) as T
		}
	} catch (err) {
		if (err instanceof UpstreamError) throw err
		if (signal.aborted) throw new UpstreamError(`${url.host} timed out after ${timeoutMs / 1000} s`, 504)
		if (err instanceof SyntaxError) throw new UpstreamError(`${url.host} sent invalid JSON`, 502)
		throw new UpstreamError(`${url.host} could not be reached`, 502)
	}
}
