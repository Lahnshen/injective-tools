// Meme coins as registry tokens and prices: what the token registry (lib/tokens/registry.ts), the price list
// (lib/tokens/prices.ts) and GET /api/memes/tokens take from sprout.fun and runup.fun.
import type { Token } from '../../types'
import { swr } from '../tokens/util'
import { runupPrices, runupTokens } from './runup'
import { sproutPrices, sproutTokens } from './sprout'

/** A coin's price in its quote asset: quote per whole coin (decimal string), and that quote's bank denom ('inj', 'erc20:0x…'). */
export type MemePrice = { denom: string; price: string; quoteDenom: string }

/** Both launchpads' results; one failing is left out, both failing throws. */
async function both<T>(sprout: Promise<T[]>, runup: Promise<T[]>): Promise<T[]> {
	const [s, r] = await Promise.allSettled([sprout, runup])
	if (s.status === 'rejected' && r.status === 'rejected') throw s.reason
	for (const x of [s, r]) if (x.status === 'rejected') console.warn('memes: a launchpad failed, using the other:', x.reason instanceof Error ? x.reason.message : x.reason)
	return [...(s.status === 'fulfilled' ? s.value : []), ...(r.status === 'fulfilled' ? r.value : [])]
}

/** Every sprout.fun and runup.fun coin as a registry token (kind, decimals, logo, launchpad), without prices, fakes or copies. */
export async function memeTokens(): Promise<Token[]> {
	const seen = new Set<string>()
	return (await both(sproutTokens(), runupTokens())).filter((t) => !seen.has(t.denom) && !!seen.add(t.denom))
}

const OLDEST_MS = 30 * 60_000

/**
 * Every coin's price in its quote asset, where known. The last answer comes at once while a newer one loads (every
 * 30 s), so the app's price list never waits on sprout's API; one older than half an hour is no price any more.
 */
export const memePrices = (): Promise<MemePrice[]> => swr('memes:prices', 30_000, () => both(sproutPrices(), runupPrices()), OLDEST_MS)
