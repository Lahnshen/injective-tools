import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { CORS_ORIGIN, HOST, PORT, PRODUCTION, STATIC_DIR } from './config'
import { UpstreamError } from './lib/http'
import { logWithoutAddresses } from './lib/log'
import { browserScheme } from './lib/proxy'
import { rateLimit } from './lib/ratelimit'
import { spa } from './static'
import { router as tokens } from './routes/tokens'
import { router as choice } from './routes/choice'
import { router as memes } from './routes/memes'
import { router as nfts } from './routes/nfts'
import { router as stake } from './routes/stake'
import { router as lend } from './routes/lend'
import { router as buyback } from './routes/buyback'
import { router as governance } from './routes/governance'
import { router as stats } from './routes/stats'
import { router as approvals } from './routes/approvals'
import { router as explorer } from './routes/explorer'

// On a server that others use, the log names nobody (the privacy policy says so).
if (PRODUCTION) logWithoutAddresses()

// The app's API, mounted at /api below.
const api = new Hono()

// CORS only where configured (see config.ts): the web app itself is on the same origin.
if (CORS_ORIGIN === '*' || CORS_ORIGIN.length) api.use('*', cors({ origin: CORS_ORIGIN }))

// Per-client limits (lib/ratelimit.ts), after CORS so a 429 carries its headers and preflights don't count. The stricter
// rules cover the routes that cost upstream calls per request, so that no single client can use up the LCD allowance
// everyone shares (15 calls a second, lib/http.ts): balances and the other account reads cost a handful of LCD calls each,
// resolve one per unknown denom (5 per request), Choice routes a call to Choice. For scale, measured with a wallet
// connected: a page makes 5 API requests (/perps) to 15 (the portfolio) when it opens, and the explorer 19 in its first
// 35 s, eight of them its live figures; a swap form re-quotes about 4 times a minute; a wallet's balances are asked for
// twice when a page opens (the bank's part first, the same read), then 3 times a minute, BuyBack's account twice.
const prefix = (p: string) => (path: string) => path.startsWith(p)
/** What one account holds or has done in a feature: read when its page or the portfolio opens, and after a transaction. */
const accountRead = (p: string) => ({ match: prefix(p), perMinute: 20, burst: 15 })
api.use(
	'*',
	rateLimit([
		{ perMinute: 300, burst: 120 },
		{ match: prefix('/api/tokens/balances/'), perMinute: 40, burst: 24 },
		{ match: prefix('/api/choice/route'), perMinute: 60, burst: 20 },
		{ match: prefix('/api/tokens/resolve'), perMinute: 30, burst: 30 },
		// The portfolio asks three ranges when it opens, a swap one or two per pair; a cold one costs a few calls to DefiLlama.
		{ match: prefix('/api/tokens/history'), perMinute: 60, burst: 30 },
		// A token's page asks every few seconds while a long list is being read; reading one costs up to a hundred LCD calls.
		{ match: prefix('/api/tokens/holders'), perMinute: 40, burst: 20 },
		// The web asks for an account's NFTs again every few seconds while names and pictures are still being read; each
		// answer within 30 s of the last one reads nothing on chain (what's held is cached).
		{ match: prefix('/api/nfts/owned/'), perMinute: 40, burst: 20 },
		accountRead('/api/lend/account/'),
		accountRead('/api/buyback/account/'),
		accountRead('/api/memes/holdings/'),
		accountRead('/api/approvals/'),
		// BuyBack sign-in and ticket: each call costs calls to Injective's BuyBack service.
		{ match: prefix('/api/buyback/auth/start'), perMinute: 10, burst: 5 },
		{ match: prefix('/api/buyback/ticket'), perMinute: 10, burst: 5 },
		// The explorer's home page polls /api/stats/live every few seconds and the rest about once a minute; every viewer
		// shares the same answers, so this only stops floods.
		{ match: prefix('/api/stats/'), perMinute: 60, burst: 30 },
		// A transaction's page asks once for its input and once for its logs, a contract's once; unknown names cost a call to Sourcify.
		{ match: prefix('/api/explorer/signatures'), perMinute: 60, burst: 30 },
	]),
)

api.get('/health', (c) => c.json({ ok: true, time: Date.now() }))
api.route('/tokens', tokens)
api.route('/choice', choice)
api.route('/memes', memes)
api.route('/nfts', nfts)
api.route('/stake', stake)
api.route('/lend', lend)
api.route('/buyback', buyback)
api.route('/governance', governance)
api.route('/stats', stats)
api.route('/approvals', approvals)
api.route('/explorer', explorer)

// Hono keeps a mounted app's error handler but not its notFound handler, so unknown API paths get this catch-all route
// (it runs after CORS, and only when no route above answered).
api.all('*', (c) => c.json({ error: 'Not found' }, 404))
// UpstreamError and HTTPException messages are written for the client (an upstream's own words, a bad parameter).
// Anything else is a bug: its message stays in the log, the client gets a generic one.
api.onError((err, c) => {
	const known = err instanceof UpstreamError || err instanceof HTTPException
	const status = known ? err.status : 500
	if (status >= 500) console.error(c.req.method, c.req.path, err)
	return c.json({ error: (known && err.message) || 'Internal error' }, status as 500)
})

const app = new Hono()
// Behind a trusted proxy the site is HTTPS only: over plain HTTP anyone on the way could change what a wallet is asked
// to sign.
app.use('*', async (c, next) => {
	if (browserScheme(c) !== 'http') return next()
	return c.redirect(Object.assign(new URL(c.req.url), { protocol: 'https:' }).href, 308)
})
// Every response (JSON, scripts, styles, images) is what its Content-Type says.
app.use('*', async (c, next) => {
	await next()
	c.res.headers.set('X-Content-Type-Options', 'nosniff')
})
// gzip for API answers. A router that compresses on its own (the token list: ~2 MB of JSON, zipped once) is left alone:
// this skips responses that already carry Content-Encoding.
app.use('/api/*', compress())
app.route('/api', api)

// Production: the built web app on the same origin, after the API so /api/* never falls back to index.html.
const serveSpa = PRODUCTION && existsSync(join(STATIC_DIR, 'index.html'))
if (serveSpa) app.route('/', spa(STATIC_DIR))

// Bun.serve rather than a default export: Bun prints its own start line for those, and one line is enough.
// idleTimeout: Bun closes a request after 10 s by default; a cold token registry or a slow upstream can take longer.
// maxRequestBodySize: the API reads no request bodies (GETs only), so there is no reason to accept Bun's 128 MB.
const server = Bun.serve({ port: PORT, hostname: HOST, fetch: app.fetch, idleTimeout: 60, maxRequestBodySize: 1024 * 1024 })

const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${server.port}`
const mode = serveSpa
	? `web app from ${STATIC_DIR}`
	: PRODUCTION
		? `API only: no web build at ${STATIC_DIR} (run bun run build)`
		: 'API only (development; the web app runs on vite dev)'
console.log(`Injective Tools on ${url} (API at /api; ${mode})`)
