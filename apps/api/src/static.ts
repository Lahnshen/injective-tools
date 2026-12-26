import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Hono, type MiddlewareHandler } from 'hono'
import { compress } from 'hono/compress'
import { serveStatic } from 'hono/serve-static'
import { browserScheme } from './lib/proxy'

// The built web app (SvelteKit adapter-static, SPA mode) served next to the API in production.
//   - A file that exists is served as is. /_app/immutable/* has content hashes in its names and /fonts/* a version, so
//     browsers keep them for a year; everything else (index.html, favicon, version.json…) is revalidated on every load.
//   - A missing file under /_app gets a 404. Any other GET/HEAD gets index.html, and the client router renders the page
//     (/swap, /memes/abc…).
// Mount this after the API: unknown /api/* paths must get the API's JSON 404, never index.html.

const IMMUTABLE = 'public, max-age=31536000, immutable'
// no-transform: the page arrives as built. Without it Cloudflare adds its analytics script to HTML, which the policy below
// would block, with an error in the console of every page.
const REVALIDATE = 'no-cache, no-transform'

/**
 * The Content-Security-Policy of the HTML pages. Its point is script-src: only this origin's files and the inline
 * <script>s the build wrote into its HTML (the theme snippet, SvelteKit's bootstrap), allowed by their hashes, so an
 * injected inline script or a script from another host doesn't run. No 'unsafe-eval': nothing in the bundle needs it.
 * The rest is as open as the app needs:
 *   connect-src https: wss:  the browser calls many hosts itself (Injective LCD/gRPC-web/indexer/EVM RPC, the bridge's
 *                            API and every chain's RPC it names, TrueCurrent's wss stream).
 *   img-src/media-src https: token logos and NFT media come from any host (and data: URIs, e.g. wallet icons).
 *   style-src 'unsafe-inline' Svelte writes style attributes; styles can't run code.
 * Wallet extensions are unaffected: their providers are injected from extension URLs or the extension's own world, which
 * page CSP doesn't govern.
 */
function policy(scriptHashes: string[]): string {
	return [
		"default-src 'self'",
		`script-src 'self' ${scriptHashes.join(' ')}`.trim(),
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: blob: https:",
		"media-src 'self' data: blob: https:",
		"font-src 'self' data:",
		"connect-src 'self' https: wss:",
		"worker-src 'self' blob:",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join('; ')
}

type Build = { csp: string }

/**
 * Strings that only a build carrying the development wallet contains: the marker apps/web/src/lib/wallet/dev.ts exports
 * and puts in an error message (keep the two in step), and the key's variable name (a bundle that reads
 * `import.meta.env` whole gets every VITE_* variable inlined, names included). The key's value itself is inlined as a
 * bare string, so the module is what can be recognized.
 */
const DEV_WALLET_SIGNS = ['injective-tools/dev-wallet-module', 'VITE_DEV_PRIVATE_KEY']

/**
 * What the build in `dir` needs: 'sha256-…' sources for every inline <script> of its HTML files (no src attribute: their
 * text runs). A build that carries the dev wallet would hand its private key to every visitor: the server stops instead
 * (exit 1), at startup and when such a build replaces the one being served.
 */
function inspect(dir: string): Build {
	const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
	const hashes = new Set<string>()
	for (const file of files.filter((f) => f.endsWith('.html')))
		for (const [, attrs, body] of readFileSync(join(dir, file), 'utf8').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))
			if (!/\bsrc\s*=/i.test(attrs!) && body!.trim()) hashes.add(`'sha256-${createHash('sha256').update(body!).digest('base64')}'`)
	const devWallet = files.find((f) => {
		if (!f.endsWith('.js')) return false
		const text = readFileSync(join(dir, f), 'utf8')
		return DEV_WALLET_SIGNS.some((sign) => text.includes(sign))
	})
	if (devWallet) {
		console.error(`${join(dir, devWallet)} contains the development wallet (VITE_DEV_PRIVATE_KEY): refusing to serve this build. Rebuild the web app with \`bun run build\` and without that variable set.`)
		process.exit(1)
	}
	return { csp: policy([...hashes]) }
}

/** The build's facts, worked out again when index.html changes (a rebuild in place). */
function watchBuild(dir: string): () => Build {
	const index = join(dir, 'index.html')
	let mtime = Number.NaN
	let build: Build = { csp: policy([]) }
	return () => {
		const now = statSync(index, { throwIfNoEntry: false })?.mtimeMs ?? 0
		if (now !== mtime) {
			build = inspect(dir)
			mtime = now
		}
		return build
	}
}

/**
 * Features the app never uses, so a script that gets in can't ask for them. USB and HID stay allowed: hardware wallets
 * (Ledger, Trezor) talk over WebUSB/WebHID.
 */
const PERMISSIONS = 'camera=(), microphone=(), geolocation=(), payment=()'

/**
 * Headers for HTML documents: the CSP above, no framing, no full URLs in Referer, the permissions above, and HSTS when a
 * trusted proxy (TRUST_PROXY=1) says the browser came over HTTPS.
 */
const htmlHeaders = (build: () => Build): MiddlewareHandler => async (c, next) => {
	await next()
	if (!c.res.headers.get('Content-Type')?.startsWith('text/html')) return
	c.res.headers.set('Content-Security-Policy', build().csp)
	c.res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
	c.res.headers.set('X-Frame-Options', 'DENY')
	c.res.headers.set('Permissions-Policy', PERMISSIONS)
	if (browserScheme(c) === 'https') c.res.headers.set('Strict-Transport-Security', 'max-age=31536000')
}

const isDir = (path: string) => {
	try {
		return statSync(path).isDirectory()
	} catch {
		return false
	}
}

/** Bun.file streams from disk; null when the file is missing so serveStatic moves on. */
const getContent = async (path: string) => {
	const file = Bun.file(path)
	return (await file.exists()) ? file : null
}

export function spa(dir: string): Hono {
	const app = new Hono()

	// gzip for text (html, js, css, json, svg); images and woff2 are already compressed and pass through.
	// Responses that already carry Content-Encoding (the precompressed files below) are left alone.
	const build = watchBuild(dir)
	build() // now, so a build that carries the dev wallet stops the server at startup
	app.use('*', compress())
	app.use('*', htmlHeaders(build))

	app.use(
		'*',
		serveStatic({
			root: dir,
			// Serves file.br / file.gz instead when they exist (adapter-static's `precompress` option makes them).
			precompressed: true,
			getContent,
			isDir,
			onFound: (_path, c) => {
				c.header('Cache-Control', /^\/(_app\/immutable|fonts)\//.test(c.req.path) ? IMMUTABLE : REVALIDATE)
			},
		}),
	)

	// A missing build file belongs to another build (a tab opened before an update asks for it): a 404, not the page.
	app.get('/_app/*', (c) => c.text('Not found', 404, { 'Cache-Control': 'no-store' }))

	// SPA fallback. Read from disk each time so a rebuild in place is picked up without a restart.
	const index = join(dir, 'index.html')
	app.get('*', (c) =>
		c.body(Bun.file(index), 200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': REVALIDATE }),
	)

	return app
}
