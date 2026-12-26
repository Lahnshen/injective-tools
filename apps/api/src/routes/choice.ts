import { Hono } from 'hono'
import { cached } from '../lib/cache'
import { UpstreamError } from '../lib/http'

// /api/choice: a server-side proxy for Choice's v2 API (https://evm-api.choice.exchange). Choice asks third-party sites
// to call it from a server, not from browsers (docs/research/choice.md §7). Only these two paths are proxied, and
// every parameter is checked first, so it can't be used to reach anything else on Choice's API. (Choice's /assets is
// not: which ERC-20 a bank denom is comes from the chain's token pairs, never from Choice.)
//   GET /route?tokenIn&tokenOut&amountIn&slippageBps&recipient&sender&vms&convert   Choice's /route, cached 3 s
//   GET /health         { status, features } from Choice's /health, cached 30 s
// Choice's JSON is passed through unchanged. Upstream errors keep Choice's own message as `error`, with
// `upstreamStatus`: "no route" for this pair or size (Choice's 404, or 422 "could not price") is a 404, a bad parameter
// a 400, anything else (outage, rate limit, timeout) a 502.
export const router = new Hono()

const CHOICE_API = 'https://evm-api.choice.exchange'
const ROUTE_TIMEOUT_MS = 10_000
// Every open swap tab re-quotes every 15 s and this server calls Choice without an API key, from one IP for all users:
// identical requests within 3 s share one answer. Short enough that the client's own "older than 10 s → ask again"
// check before signing still gets a fresh one.
const ROUTE_TTL_MS = 3_000

type Upstream = { status: number; body: unknown }

/** One GET on Choice's API: the status and the JSON body (undefined when it isn't JSON). Throws on timeout or network failure. */
async function choiceGet(path: string, timeoutMs = 15_000): Promise<Upstream> {
	let res: Response
	try {
		res = await fetch(CHOICE_API + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
	} catch (err) {
		const timedOut = err instanceof Error && err.name === 'TimeoutError'
		throw new UpstreamError(timedOut ? 'Choice did not answer in time.' : 'Choice could not be reached.')
	}
	return { status: res.status, body: await res.json().catch(() => undefined) }
}

/** Choice's own words for a failed answer: its `error`, then its `detail` when it gives one. */
function choiceMessage({ status, body }: Upstream): string {
	const b = body as { error?: unknown; detail?: unknown } | undefined
	const error = typeof b?.error === 'string' ? b.error : `Choice answered ${status}`
	return typeof b?.detail === 'string' ? `${error}: ${b.detail}` : error
}

/** A non-200 answer from Choice, thrown out of cached() so it is never kept. */
class ChoiceRefused extends Error {
	constructor(readonly upstream: Upstream) {
		super(choiceMessage(upstream))
	}
}

// --- Parameters ---

/** A token as Choice's /route takes it: a 0x address, or a bank denom / CW20 address (Cosmos denom rules). */
const TOKEN = /^(?:0x[0-9a-fA-F]{40}|[a-zA-Z][a-zA-Z0-9/:._-]{2,127})$/
const ROUTE_PARAMS: Record<string, RegExp> = {
	tokenIn: TOKEN,
	tokenOut: TOKEN,
	amountIn: /^[1-9]\d{0,77}$/,
	slippageBps: /^(?:\d{1,3}|[1-9]\d{3}|10000)$/,
	recipient: /^0x[0-9a-fA-F]{40}$/,
	sender: /^inj1[02-9ac-hj-np-z]{38}$/,
	vms: /^(?:evm|wasm|evm,wasm|wasm,evm)$/,
	convert: /^(?:true|false|both)$/,
}
const REQUIRED = ['tokenIn', 'tokenOut', 'amountIn', 'slippageBps']

// --- /route ---

router.get('/route', async (c) => {
	// Passed on in this order, so identical requests share one key.
	const query = new URLSearchParams()
	for (const [name, valid] of Object.entries(ROUTE_PARAMS)) {
		const value = c.req.query(name)
		if (!value) continue
		if (!valid.test(value)) return c.json({ error: `${name} is not valid.` }, 400)
		query.set(name, value)
	}
	const missing = REQUIRED.filter((name) => !query.has(name))
	if (missing.length) return c.json({ error: `Missing ${missing.join(', ')}.` }, 400)

	const search = query.toString()
	c.header('cache-control', 'no-store')
	try {
		// maxStaleMs 0: a failed refresh is never answered with an older route. Errors aren't cached (cached() keeps
		// only values; a ChoiceRefused is thrown out of it).
		const key = `choice:route:${search.replace(/0x[0-9a-f]{40}/gi, (a) => a.toLowerCase())}`
		const body = await cached(
			key,
			ROUTE_TTL_MS,
			async () => {
				const up = await choiceGet(`/route?${search}`, ROUTE_TIMEOUT_MS)
				if (up.status !== 200 || up.body === undefined) throw new ChoiceRefused(up)
				return up.body as object
			},
			0,
		)
		return c.json(body)
	} catch (err) {
		if (!(err instanceof ChoiceRefused)) throw err
		const { status } = err.upstream
		const code = status === 404 || status === 422 ? 404 : status === 400 ? 400 : 502
		return c.json({ error: err.message, upstreamStatus: status }, code)
	}
})

// --- /health ---

type Health = { status?: string; features?: Record<string, boolean> }

router.get('/health', async (c) => {
	const health = await cached('choice:health', 30_000, async () => {
		const up = await choiceGet('/health')
		if (up.status !== 200 || up.body === undefined) throw new UpstreamError(choiceMessage(up))
		const { status, features } = up.body as Health
		return { status: status ?? 'unknown', features: features ?? {} }
	})
	return c.json(health)
})
