import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { Hono, type Context } from 'hono'
import { isAccountAddress } from '../lib/address'
import { getHistory, HISTORY_MAX_DENOMS } from '../lib/history'
import { isRange } from '../lib/history/grid'
import { getBalances, getBankBalances } from '../lib/tokens/balances'
import { holdersOf } from '../lib/tokens/holders'
import { perpLogos } from '../lib/tokens/perp-logos'
import { getPrices, pricesForVisitor } from '../lib/tokens/prices'
import { getRegistry, warmRegistry, type Registry } from '../lib/tokens/registry'
import { lookupTokens, RESOLVE_MAX, RESOLVE_UNKNOWN_MAX } from '../lib/tokens/resolve'
import type { Token } from '../types'

// /api/tokens — the token registry, USD prices and account balances.
//   GET /                     Token[]  the whole registry, priceUsd filled where known
//   GET /?prices=0            Token[]  the same without priceUsd. Its ETag (a hash of the text) changes only when a
//                             registry rebuild changes the list, which is rare, where prices change every minute.
//   GET /?part=listed         Token[]  only the listed (verified) tokens, without priceUsd: a twelfth of the list's bytes
//   GET /?part=rest           Token[]  the others. The web app loads the two parts and /prices side by side: names and
//                             prices are there with the small one, and a reload revalidates both to a 304.
//   GET /prices               Record<denom, number> USD
//                             All of them carry a weak ETag and Cache-Control: no-cache, so browsers revalidate on each
//                             load and get a 304 (no body) while nothing changed.
//   GET /resolve?denoms=a,b   Token[]  for any denoms (max 100), in the order asked. Only the first 5 outside the
//                             registry are looked up on the chain, and a denom the chain couldn't answer for right now
//                             (busy, timeout) is left out: ask again for the denoms missing from the answer.
//   GET /balances/:address    { bank: Balance[], cw20: Balance[], evm: Balance[] }  base units, no zeros; evm: plain
//                             ERC-20s ('erc20:<0x…>', MultiVM ones are in bank); ?fresh=1 re-reads now (after a tx):
//                             at most every 1.5 s per address, CW20s every 5 s; ?part=bank answers with the bank's
//                             alone, a second or two sooner (the others are in `missing`)
//   GET /history?denoms=a,b&range=1d|7d|30d|90d|1y   { range, times: ms[], prices: Record<denom, (USD | null)[]> }
//                             each denom URI-encoded (max 80). Shared evenly spaced times, the last at most one step old;
//                             null before a token's first known price; a token without a usable history is left out.
//   GET /holders?denom=       its 100 biggest holders (base units), how many there are and its supply:
//                             { state: 'ready', total, supply, top: { address, amount }[], missing? }; a long list is
//                             read in the background: { state: 'reading', read } until then, ask again in a few seconds;
//                             { state: 'unlisted' } for INJ and for ERC-20s whose owners nobody lists
//   GET /perp-logos?symbols=BTC,XAU   Record<symbol, URL>  logos of what perps trade and no token list has (max 50)
export const router = new Hono()

warmRegistry()

/** Prices are best effort: a token list without prices beats an error. */
const pricesOrNone = () =>
	getPrices().catch((err) => {
		console.warn('token prices unavailable:', err instanceof Error ? err.message : err)
		return {} as Record<string, number>
	})

const withPrices = (tokens: Token[], prices: Record<string, number>) =>
	tokens.map((t) => (prices[t.denom] !== undefined ? { ...t, priceUsd: prices[t.denom] } : t))

/** A JSON answer serialized once, with its weak ETag (a hash of that text); gzipped once too, when first asked for. */
type Payload = { body: string; etag: string; gzip?: Uint8Array<ArrayBuffer> }

/**
 * Builds the payload from `inputs` once and keeps it while they stay the same objects: the registry and prices caches
 * hand out the same object until they refresh, so the 2 MB registry is serialized and hashed once per refresh, not
 * once per request.
 */
function payloadOf<A extends unknown[]>(make: (...inputs: A) => unknown) {
	let last: { inputs: A; payload: Payload } | undefined
	return (...inputs: A): Payload => {
		if (!last || inputs.some((input, i) => input !== last!.inputs[i])) {
			const body = JSON.stringify(make(...inputs))
			last = { inputs, payload: { body, etag: `W/"${createHash('sha1').update(body).digest('base64url')}"` } }
		}
		return last.payload
	}
}

// If-None-Match compares weakly (W/"x" matches "x"); * matches any.
const notModified = (ifNoneMatch: string | undefined, etag: string) =>
	!!ifNoneMatch && (ifNoneMatch.trim() === '*' || ifNoneMatch.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag.slice(2)))

function send(c: Context, payload: Payload) {
	c.header('ETag', payload.etag)
	c.header('Cache-Control', 'no-cache')
	c.header('Vary', 'Accept-Encoding', { append: true })
	if (notModified(c.req.header('If-None-Match'), payload.etag)) return c.body(null, 304)
	c.header('Content-Type', 'application/json')
	if (!/\bgzip\b/.test(c.req.header('Accept-Encoding') ?? '')) return c.body(payload.body)
	c.header('Content-Encoding', 'gzip')
	return c.body((payload.gzip ??= new Uint8Array(gzipSync(payload.body))))
}

const registryPayload = payloadOf((registry: Registry) => registry.tokens)
const listedPayload = payloadOf((registry: Registry) => registry.tokens.filter((t) => t.verified))
const restPayload = payloadOf((registry: Registry) => registry.tokens.filter((t) => !t.verified))
const tokensPayload = payloadOf((registry: Registry, prices: Record<string, number>) => withPrices(registry.tokens, prices))
const pricesPayload = payloadOf((prices: Record<string, number>) => prices)

router.get('/', async (c) => {
	const part = c.req.query('part')
	if (part === 'listed') return send(c, listedPayload(await getRegistry()))
	if (part === 'rest') return send(c, restPayload(await getRegistry()))
	if (c.req.query('prices') === '0') return send(c, registryPayload(await getRegistry()))
	const [registry, prices] = await Promise.all([getRegistry(), pricesOrNone()])
	return send(c, tokensPayload(registry, prices))
})

router.get('/prices', async (c) => send(c, pricesPayload(await pricesForVisitor())))

router.get('/resolve', async (c) => {
	const denoms = [...new Set((c.req.query('denoms') ?? '').split(',').map((d) => d.trim()).filter(Boolean))]
	if (!denoms.length) return c.json({ error: 'Pass denoms=a,b,c' }, 400)
	if (denoms.length > RESOLVE_MAX) return c.json({ error: `At most ${RESOLVE_MAX} denoms per request` }, 400)
	if (denoms.some((d) => d.length > 128)) return c.json({ error: 'Denom too long' }, 400)
	const [tokens, prices] = await Promise.all([lookupTokens(denoms, RESOLVE_UNKNOWN_MAX), pricesOrNone()])
	return c.json(withPrices(tokens.filter((t) => t !== undefined), prices))
})

router.get('/balances/:address', async (c) => {
	const address = c.req.param('address')
	if (!isAccountAddress(address)) return c.json({ error: 'Not an Injective address (inj1…, 42 characters)' }, 400)
	if (c.req.query('part') === 'bank') return c.json(await getBankBalances(address))
	return c.json(await getBalances(address, c.req.query('fresh') === '1'))
})

router.get('/history', async (c) => {
	const range = c.req.query('range')
	if (!isRange(range)) return c.json({ error: 'range must be 1d, 7d, 30d, 90d or 1y' }, 400)
	// Split before decoding: each denom is URI-encoded on its own.
	const raw = /[?&]denoms=([^&]*)/.exec(new URL(c.req.url).search)?.[1] ?? ''
	let denoms: string[]
	try {
		denoms = [...new Set(raw.split(',').map((d) => decodeURIComponent(d).trim()).filter(Boolean))]
	} catch {
		return c.json({ error: 'denoms must be URI-encoded' }, 400)
	}
	if (!denoms.length) return c.json({ error: 'Pass denoms=a,b,c' }, 400)
	if (denoms.length > HISTORY_MAX_DENOMS) return c.json({ error: `At most ${HISTORY_MAX_DENOMS} denoms per request` }, 400)
	if (denoms.some((d) => d.length > 128)) return c.json({ error: 'Denom too long' }, 400)
	const history = await getHistory(denoms, range)
	c.header('Cache-Control', 'private, max-age=60')
	return c.json(history)
})

router.get('/holders', async (c) => {
	const denom = c.req.query('denom')?.trim()
	if (!denom || denom.length > 128) return c.json({ error: 'Pass denom=' }, 400)
	return c.json(await holdersOf(denom))
})

router.get('/perp-logos', async (c) => {
	const symbols = [...new Set((c.req.query('symbols') ?? '').split(',').map((s) => s.trim()).filter(Boolean))]
	if (!symbols.length) return c.json({ error: 'Pass symbols=BTC,XAU' }, 400)
	if (symbols.length > 50) return c.json({ error: 'At most 50 symbols per request' }, 400)
	const logos = await perpLogos(symbols)
	c.header('Cache-Control', 'public, max-age=3600')
	return c.json(logos)
})
