import { resolve } from 'node:path'

// Injective mainnet, official endpoints only (InjectiveLabs' sentry nodes). Each can be overridden with an env var.
const env = process.env

export const CHAIN_ID = 'injective-1'
export const EVM_CHAIN_ID = 1776

export const LCD = (env.LCD_URL ?? 'https://sentry.lcd.injective.network').replace(/\/$/, '')
export const INDEXER = env.INDEXER_URL ?? 'https://sentry.exchange.grpc-web.injective.network'
export const EVM_RPC = env.EVM_RPC_URL ?? 'https://sentry.evm-rpc.injective.network/'

export const PORT = Number(env.PORT ?? 8790)
export const HOST = env.HOST ?? '0.0.0.0'

/** True under NODE_ENV=production: the server then also serves the built web app (see static.ts). */
export const PRODUCTION = env.NODE_ENV === 'production'

/**
 * Browser origins allowed to call the API from another origin: CORS_ORIGIN, comma-separated, or * for any. Unset, any
 * origin in development (pages on other dev ports) and none in production, where the web app is on the same origin and
 * needs no CORS. An empty list means no CORS headers at all.
 */
const corsOrigin = env.CORS_ORIGIN?.trim() || (PRODUCTION ? '' : '*')
export const CORS_ORIGIN: '*' | string[] =
	corsOrigin === '*' ? '*' : corsOrigin.split(',').map((o) => o.trim()).filter(Boolean)

/**
 * TRUST_PROXY=1: the server runs behind one reverse proxy. Client addresses then come from the X-Forwarded-For entry
 * that proxy added (for rate limits), and X-Forwarded-Proto says whether the browser used HTTPS (for HSTS). Without
 * it those headers are ignored: anyone can send them.
 */
export const TRUST_PROXY = env.TRUST_PROXY === '1'
/** The built SvelteKit app (adapter-static output). Default: apps/web/build next to this app. */
export const STATIC_DIR = resolve(env.STATIC_DIR ?? resolve(import.meta.dir, '../../web/build'))
