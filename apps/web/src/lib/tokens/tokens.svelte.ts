// The token registry and USD prices, loaded once from the API (GET /api/tokens?part=listed, ?part=rest and
// /api/tokens/prices) and refreshed in the background: prices every 60 s while the tab is visible. Denoms the registry
// doesn't know are added with resolveTokens().
import { apiGet } from '$lib/api'
import { toHuman } from '$lib/format'
import { INJ_DENOM, USDC_DENOM } from '$lib/injective/config'
import type { Token, TokenKind } from './types'

const PRICES_EVERY_MS = 60_000
const RESOLVE_BATCH = 5 // the API looks up at most 5 denoms it doesn't know per request

// list, byDenom and prices are ~7k entries, so they are raw state: replaced as a whole on each update (never mutate
// them in place), which keeps reads cheap (no deep proxies).
class TokenRegistry {
	/** Every known token: the registry (verified first), then tokens resolved on demand. */
	list = $state.raw<Token[]>([])
	/** Lookup by Token.denom. */
	byDenom = $state.raw<Record<string, Token>>({})
	/** USD price by Token.denom. */
	prices = $state.raw<Record<string, number>>({})
	/** The listed tokens are in, with the prices: a moment before all of them. */
	listed = $state(false)
	/** All of them are in: what `byDenom` lacks now is in no list. */
	loaded = $state(false)
	error = $state('')
}

export const tokens = new TokenRegistry()

/**
 * INJ and USDC as the registry lists them, there before it loads (and if it fails), so no page shows those two by their
 * raw denoms. The registry's own entries replace these once it's in.
 */
const LOGOS = 'https://imagedelivery.net/lPzngbR8EltRfBOi_WYaXw'
const SEED: Token[] = [
	{ denom: INJ_DENOM, symbol: 'INJ', name: 'Injective', decimals: 18, logo: `${LOGOS}/7123d071-0def-459a-16b9-d85e8ea04700/public`, kind: 'native', verified: true, sources: ['injective-lists'] },
	{
		denom: USDC_DENOM,
		symbol: 'USDC',
		name: 'USD Coin',
		decimals: 6,
		logo: `${LOGOS}/c09b0eff-fd4a-4756-e5c9-f6bf8ac0c900/public`,
		kind: 'evm',
		erc20: `0x${USDC_DENOM.slice('erc20:0x'.length)}`,
		verified: true,
		sources: ['injective-lists'],
	},
]

/** The registry as the API sent it (SEED until then), and the tokens added by resolveTokens() (kept across reloads). */
let registry: Token[] = SEED
let resolved: Token[] = []
let pricesAt = 0

/** Sets list and byDenom (each token's priceUsd taken from `prices`) and prices in one go. */
function publish(prices: Record<string, number>) {
	const known = new Set(registry.map((t) => t.denom))
	const list = [...registry, ...resolved.filter((t) => !known.has(t.denom))].map((t) => withPrice(t, prices[t.denom]))
	tokens.list = list
	tokens.byDenom = Object.fromEntries(list.map((t) => [t.denom, t]))
	tokens.prices = prices
}

function withPrice(t: Token, price: number | undefined): Token {
	if (t.priceUsd === price) return t
	if (price !== undefined) return { ...t, priceUsd: price }
	const { priceUsd: _, ...rest } = t
	return rest
}

/** Resolved once the first page stands: on a slow line the list's long tail (360 KB) would hold up the page's own scripts. */
let stands!: () => void
const standing = new Promise<void>((resolve) => {
	stands = resolve
	setTimeout(resolve, 5_000) // whatever happens to the page
})
/** Said by the root layout when it's there, and the page in it. */
export const pageStands = () => stands()

let loading: Promise<void> | undefined
let loadedAt = 0
/** A list younger than this is reused: several sections and pages call loadTokens() on one page load. */
const FRESH_MS = 60_000

/**
 * Loads the registry and prices. Concurrent calls share one request; a list loaded in the last minute is reused.
 * The list comes in two parts: the listed tokens (a twelfth of the bytes, and what nearly every page shows) with the
 * page's scripts, the rest once the page stands. Neither carries prices: their ETags then stay the same until the
 * registry changes, so a reload gets a 304 instead of 2 MB. Prices come separately and are best effort (on failure the
 * last ones stay, and the next tick asks again).
 */
export function loadTokens(): Promise<void> {
	if (tokens.loaded && Date.now() - loadedAt < FRESH_MS) return Promise.resolve()
	loading ??= (async () => {
		const first = !tokens.loaded
		const pricing = apiGet<Record<string, number>>('/tokens/prices').catch(() => undefined)
		const long = standing.then(() => apiGet<Token[]>('/tokens?part=rest'))
		long.catch(() => {}) // waited for below
		try {
			const listed = await apiGet<Token[]>('/tokens?part=listed')
			// The first time each part is shown as it comes: names, then prices, then the tokens nobody lists.
			if (first) {
				registry = listed
				publish(tokens.prices)
			}
			const prices = await pricing
			if (prices) {
				pricesAt = Date.now()
				publish(prices)
			}
			tokens.listed = true
			const rest = await long
			// A token in both (the registry changed between the two answers) counts once.
			const known = new Set(listed.map((t) => t.denom))
			registry = [...listed, ...rest.filter((t) => !known.has(t.denom))]
			publish(tokens.prices)
			loadedAt = Date.now()
			tokens.loaded = true
			tokens.error = ''
		} catch (err) {
			tokens.error = err instanceof Error ? err.message : 'Could not load the token list.'
		} finally {
			loading = undefined
		}
	})()
	return loading
}

/** Re-reads USD prices (GET /api/tokens/prices); on failure the last prices stay. */
export async function refreshPrices(): Promise<void> {
	try {
		const prices = await apiGet<Record<string, number>>('/tokens/prices')
		pricesAt = Date.now()
		publish(prices)
	} catch {
		// Prices are best effort; the next tick tries again.
	}
}

const kindOf = (denom: string): TokenKind =>
	denom === 'inj' ? 'native'
	: denom.startsWith('peggy0x') ? 'peggy'
	: denom.startsWith('ibc/') ? 'ibc'
	: denom.startsWith('factory/') ? 'factory'
	: denom.startsWith('erc20:') ? 'evm'
	: denom.startsWith('cw20:') ? 'cw20'
	: 'other'

/**
 * A token by denom; for unknown denoms, a placeholder built from the denom like the API's: symbol from its last path
 * segment, no decimals (its amounts are in base units: a guess would make them wrong by up to 10^18), unverified, no
 * sources.
 */
export function tokenOf(denom: string): Token {
	const known = tokens.byDenom[denom]
	if (known) return known
	const symbol = (denom.replace(/^(cw20|erc20):/, '').split('/').pop() || denom).slice(0, 12)
	return { denom, symbol, name: denom, decimals: 0, kind: kindOf(denom), verified: false, sources: [] }
}

/** USD value of a raw amount, when the price is known. */
export function usdValue(denom: string, raw: string | bigint): number | undefined {
	const price = tokens.prices[denom]
	if (price === undefined) return undefined
	return Number(toHuman(raw, tokenOf(denom).decimals)) * price
}

/** Denoms being resolved (or already resolved), so concurrent callers share one request. */
const resolving = new Map<string, Promise<void>>()

/**
 * Makes sure every denom is in tokens.byDenom/list: the ones the registry doesn't have are looked up with
 * GET /api/tokens/resolve (chain metadata, CW20 token_info, else a placeholder). Returns the tokens in order.
 */
export async function resolveTokens(denoms: string[]): Promise<Token[]> {
	if (!tokens.loaded) await (loading ?? loadTokens())
	const unknown = [...new Set(denoms)].filter((d) => d && !tokens.byDenom[d] && !resolving.has(d))
	for (let i = 0; i < unknown.length; i += RESOLVE_BATCH) {
		const batch = unknown.slice(i, i + RESOLVE_BATCH)
		const request = apiGet<Token[]>(`/tokens/resolve?denoms=${encodeURIComponent(batch.join(','))}`).then(
			(found) => {
				// The API leaves out denoms it couldn't look up right now (chain busy): forget them so a later call retries.
				const answered = new Set(found.map((t) => t.denom))
				for (const d of batch) if (!answered.has(d)) resolving.delete(d)
				const fresh = found.filter((t) => !tokens.byDenom[t.denom])
				if (!fresh.length) return
				resolved = [...resolved, ...fresh]
				const prices = { ...tokens.prices }
				for (const t of fresh) if (t.priceUsd !== undefined) prices[t.denom] ??= t.priceUsd
				publish(prices)
			},
			() => {
				for (const d of batch) resolving.delete(d) // let a later call try again
			},
		)
		for (const d of batch) resolving.set(d, request)
	}
	await Promise.all(denoms.map((d) => resolving.get(d)))
	return denoms.map(tokenOf)
}

publish({})

// Load on first import, then keep prices fresh while the tab is visible (and retry a failed load). This module only runs
// in the browser: the app is a single-page app (ssr = false).
void loadTokens()
const tick = () => {
	if (document.visibilityState !== 'visible') return
	if (!tokens.loaded) void loadTokens()
	else if (Date.now() - pricesAt >= PRICES_EVERY_MS - 1_000) void refreshPrices()
}
const timer = setInterval(tick, PRICES_EVERY_MS)
document.addEventListener('visibilitychange', tick)
import.meta.hot?.dispose(() => {
	clearInterval(timer)
	document.removeEventListener('visibilitychange', tick)
})
