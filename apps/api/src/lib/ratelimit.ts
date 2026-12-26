import type { Context, MiddlewareHandler } from 'hono'
import { TRUST_PROXY } from '../config'

// Per-client request limits for the API. Every request takes a token from each bucket whose rule matches its path; a
// bucket holds at most `burst` tokens and refills at `perMinute` / 60 a second. When any matching bucket is empty the
// request gets a 429 and takes nothing. Buckets live in memory (one process serves everything) and are keyed by the
// client's address (clientKey). The app's own pages stay far below these limits; they are for scripts and floods that
// would otherwise spend the shared upstream budgets (the LCD allows ~1,200 requests a minute for the whole server,
// Choice's API is called without a key).

export type Rule = {
	/** Paths this rule counts (the full path, /api/…); every request when left out. */
	match?: (path: string, method: string) => boolean
	perMinute: number
	burst: number
}

type Bucket = { tokens: number; at: number }

/** Clients tracked per rule. Past this the least recently seen go first, in batches (see cache.ts on Map deletes). */
const MAX_CLIENTS = 50_000
const EVICT_BATCH = 500
const SWEEP_MS = 60_000

class Buckets {
	private readonly map = new Map<string, Bucket>()
	private readonly perMs: number

	constructor(readonly rule: Rule) {
		this.perMs = rule.perMinute / 60_000
		// A bucket that has refilled completely is the same as no bucket: drop it.
		const fullAfterMs = rule.burst / this.perMs
		setInterval(() => {
			const now = Date.now()
			for (const [key, b] of this.map) if (now - b.at >= fullAfterMs) this.map.delete(key)
		}, SWEEP_MS).unref?.()
	}

	/** The client's bucket refilled up to `now`, moved to the end of the map (most recently seen). */
	private refill(key: string, now: number): Bucket {
		const old = this.map.get(key)
		const bucket = old ? { tokens: Math.min(this.rule.burst, old.tokens + (now - old.at) * this.perMs), at: now } : { tokens: this.rule.burst, at: now }
		this.map.delete(key)
		this.map.set(key, bucket)
		if (this.map.size > MAX_CLIENTS)
			for (const k of this.map.keys()) {
				if (this.map.size <= MAX_CLIENTS - EVICT_BATCH) break
				this.map.delete(k)
			}
		return bucket
	}

	/** Milliseconds until the client has a token here; 0 when it has one now. */
	wait(key: string, now: number): number {
		const { tokens } = this.refill(key, now)
		return tokens >= 1 ? 0 : Math.ceil((1 - tokens) / this.perMs)
	}

	take(key: string) {
		const bucket = this.map.get(key)
		if (bucket) bucket.tokens -= 1
	}
}

/** What Bun's server (the `env` Bun.serve passes to app.fetch) tells about a request's connection. */
type BunServer = { requestIP?(request: Request): { address: string } | null }

/**
 * The client's address, as a bucket key: Bun's socket peer. With TRUST_PROXY=1 and a peer on this machine (the proxy:
 * cloudflared, nginx), the last X-Forwarded-For entry instead: the one the proxy added (entries before it come from the
 * client and can be anything). A peer elsewhere reached the server directly, past the proxy: its own X-Forwarded-For
 * would let it pick a fresh bucket per request, so it's keyed by its socket address. IPv6 clients are keyed by their
 * /64, the block one subscriber or one server gets, so walking through its 2^64 addresses doesn't give fresh buckets.
 */
function clientKey(c: Context): string {
	const ip = (c.env as BunServer | undefined)?.requestIP?.(c.req.raw)?.address
	if (TRUST_PROXY && (!ip || isLoopback(ip))) {
		const forwarded = c.req.header('X-Forwarded-For')?.split(',').pop()?.trim()
		if (forwarded) return addressKey(forwarded.slice(0, 64))
	}
	return ip ? addressKey(ip) : 'unknown'
}

const isLoopback = (ip: string) => /^(?:::ffff:)?127\./i.test(ip) || ip === '::1'

function addressKey(ip: string): string {
	// IPv4, also as an IPv4-mapped IPv6 address (::ffff:1.2.3.4, how a dual-stack socket reports IPv4 peers).
	const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)
	if (v4) return v4[1]!
	if (!ip.includes(':')) return ip
	// IPv6: expand a '::' to its zero groups, keep the first four (the /64). A zone (%en0) is dropped.
	const [head = '', tail] = ip.split('%')[0]!.toLowerCase().split('::')
	const left = head ? head.split(':') : []
	const right = tail ? tail.split(':') : []
	const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
	return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/** Middleware applying `rules` to every request it sees. */
export function rateLimit(rules: Rule[]): MiddlewareHandler {
	const all = rules.map((rule) => new Buckets(rule))
	return async (c, next) => {
		const key = clientKey(c)
		const now = Date.now()
		const hit = all.filter((b) => !b.rule.match || b.rule.match(c.req.path, c.req.method))
		const waitMs = Math.max(0, ...hit.map((b) => b.wait(key, now)))
		if (waitMs > 0) {
			const seconds = Math.ceil(waitMs / 1000)
			c.header('Retry-After', String(seconds))
			return c.json({ error: `Too many requests from this address. Try again in ${seconds} s.` }, 429)
		}
		for (const b of hit) b.take(key)
		await next()
	}
}
