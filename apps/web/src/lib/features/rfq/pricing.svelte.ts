// Indicative prices from TrueCurrent's Pricing API: per market, a mark price and bid/ask by notional tier (USD).
// Indicative only: a trade fills at the makers' signed quotes; the docs ask takers to price from here rather than from
// the live quote path.
//
// It's the server stream (PricingStream, sdk-ts IndexerGrpcRfqPricerStreamV2), not the unary GetPricing that
// IndexerGrpcRfqPricerApi.fetchPricing calls: on mainnet GetPricing answers "pricing snapshot not found" for every market,
// even those the stream and GetAllPricing price (checked 2026-12-18).
import { IndexerGrpcRfqPricerStreamV2 } from '@injectivelabs/sdk-ts'
import { SvelteMap } from 'svelte/reactivity'
import { RFQ_PRICER } from './config'
import { dec, type Dec } from './decimal'

export type Tier = { notionalUsd: number; bid: Dec; ask: Dec }
/** `at`: when this browser received it (ms), so a sleeping tab's old prices can be told apart. */
export type Pricing = { marketId: string; at: number; mark: Dec; tiers: Tier[] }

// A price this old is not used: a tab that slept, or a stream that went quiet without an error.
const STALE_MS = 60_000

/** The pricing when it's recent, else undefined (the page then prices from the chain's mark). */
export const fresh = (p: Pricing | undefined, now = Date.now()) => (p && now - p.at < STALE_MS ? p : undefined)

/** The smallest tier that covers the order's notional; the largest one when the order is bigger than all of them. */
export function tierFor(pricing: Pricing | undefined, notionalUsd: number): Tier | undefined {
	if (!pricing?.tiers.length) return undefined
	return pricing.tiers.find((t) => t.notionalUsd >= notionalUsd) ?? pricing.tiers[pricing.tiers.length - 1]
}

const MAX_MARKETS = 50
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000]

type Raw = { marketId: string; markPrice: string; tiers: { notionalUsd: number; bid: string; ask: string }[] }

function toPricing(p: Raw): Pricing | undefined {
	const mark = dec(p.markPrice)
	if (mark === undefined || mark <= 0n) return undefined
	const tiers: Tier[] = []
	for (const t of p.tiers) {
		const bid = dec(t.bid)
		const ask = dec(t.ask)
		if (bid !== undefined && ask !== undefined && bid > 0n && ask > 0n) tiers.push({ notionalUsd: t.notionalUsd, bid, ask })
	}
	tiers.sort((a, b) => a.notionalUsd - b.notionalUsd)
	return { marketId: p.marketId, at: Date.now(), mark, tiers }
}

/**
 * Live pricing for a set of markets (at most 50), by market id. A market whose makers stopped pricing it is kept with
 * empty tiers (its mark price stays). The stream is opened again after a drop, with a growing delay.
 */
export class PricingFeed {
	readonly prices = new SvelteMap<string, Pricing>()
	/** The stream's last failure, '' while it works. */
	error = $state('')
	private stream = new IndexerGrpcRfqPricerStreamV2(RFQ_PRICER)
	private stop: (() => void) | undefined
	private ids: string[] = []
	private retries = 0
	private retryTimer: ReturnType<typeof setTimeout> | undefined

	/** Streams these markets from now on (the first 50); the same set again changes nothing. */
	watch(marketIds: string[]) {
		const ids = [...new Set(marketIds)].slice(0, MAX_MARKETS).sort()
		if (ids.join() === this.ids.join()) return
		this.ids = ids
		this.retries = 0
		this.open()
	}

	destroy() {
		this.ids = []
		this.close()
	}

	private open() {
		this.close()
		if (!this.ids.length) return
		const sub = this.stream.streamPricing({
			marketIds: this.ids,
			callback: (raw) => {
				const pricing = toPricing(raw)
				if (pricing) this.prices.set(pricing.marketId, pricing)
				this.retries = 0
				this.error = ''
			},
		})
		const retry = (reason: string) => {
			this.error = reason
			clearTimeout(this.retryTimer)
			this.retryTimer = setTimeout(() => this.open(), RETRY_MS[Math.min(this.retries++, RETRY_MS.length - 1)])
		}
		sub.on('error', (e: { details?: string }) => retry(e?.details || 'Prices are unavailable right now.'))
		sub.on('complete', () => retry('Prices are reconnecting…'))
		this.stop = () => sub.unsubscribe()
	}

	private close() {
		clearTimeout(this.retryTimer)
		this.stop?.()
		this.stop = undefined
	}
}
