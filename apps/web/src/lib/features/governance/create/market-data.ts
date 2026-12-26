// Chain reads for the market launch forms: the exchange module's fee rules and listing fee, token decimals, whether a
// market already exists, oracle prices and insurance funds. LCD and viem only (no sdk-ts).
//
// A launch proposal is only validated statelessly when it is submitted: a market that already exists, a missing oracle
// price or insurance fund, wrong decimals or fees the chain's rule refuses all surface when the proposal executes, after
// the vote, as a failed proposal. These reads let the forms refuse such a proposal before it is sent.
import { BigNumber } from '@injectivelabs/utils/big-number'
import { getAddress, keccak256, toBytes } from 'viem'
import { lcd } from '$lib/injective/rpc'
import type { FeeRules, OracleKind } from './market'

const TTL = 5 * 60_000

/** A promise cached for `TTL` (a failure is forgotten, so the next call retries). */
function cachedFor<T>(load: () => Promise<T>): () => Promise<T> {
	let entry: { at: number; promise: Promise<T> } | undefined
	return () => {
		if (entry && Date.now() - entry.at < TTL) return entry.promise
		const promise = load()
		entry = { at: Date.now(), promise }
		promise.catch(() => (entry = undefined))
		return promise
	}
}

// --- Exchange parameters ------------------------------------------------------------------------------------------------

type Coin = { denom: string; amount: string }
type LcdParams = {
	params: {
		relayer_fee_share_rate: string
		minimal_protocol_fee_rate: string
		spot_market_instant_listing_fee: Coin
		default_spot_maker_fee_rate: string
		default_spot_taker_fee_rate: string
	}
}
type LcdDiscounts = { fee_discount_schedule: { tier_infos?: { maker_discount_rate: string; taker_discount_rate: string }[] } | null }

/** The fee rules, plus the instant listing fee (base units) and the fee rates an instant listing gets (fractions). */
export type ExchangeRules = FeeRules & { listingFee: Coin; defaultSpotFees: { maker: BigNumber; taker: BigNumber } }

/** The exchange module's fee parameters and its fee discount schedule (the fee rule checks the deepest discounts). */
export const fetchExchangeRules = cachedFor(async (): Promise<ExchangeRules> => {
	// The LCD spells these two differently: exchangeParams, fee_discount_schedule (the other spellings answer "Not Implemented").
	const [{ params }, { fee_discount_schedule: schedule }] = await Promise.all([
		lcd<LcdParams>('/injective/exchange/v2/exchangeParams'),
		lcd<LcdDiscounts>('/injective/exchange/v2/fee_discount_schedule'),
	])
	const tiers = schedule?.tier_infos ?? []
	const deepest = (rate: (t: (typeof tiers)[number]) => string) => BigNumber.max(0, ...tiers.map((t) => new BigNumber(rate(t))))
	return {
		relayerFeeShare: new BigNumber(params.relayer_fee_share_rate),
		minimalProtocolFee: new BigNumber(params.minimal_protocol_fee_rate),
		maxMakerDiscount: deepest((t) => t.maker_discount_rate),
		maxTakerDiscount: deepest((t) => t.taker_discount_rate),
		listingFee: params.spot_market_instant_listing_fee,
		defaultSpotFees: { maker: new BigNumber(params.default_spot_maker_fee_rate), taker: new BigNumber(params.default_spot_taker_fee_rate) },
	}
})

/**
 * The minimum notional the chain requires per quote denom (human units). An instant listing must use one of these quote
 * denoms, with at least that notional (governance sets the list: USDC 1, INJ 0.1, USDT 1 in Dec 2026).
 */
export const fetchDenomMinNotionals = cachedFor(async () => {
	const { denom_min_notionals: list } = await lcd<{ denom_min_notionals: { denom: string; min_notional: string }[] }>(
		'/injective/exchange/v2/denom_min_notionals',
	)
	return Object.fromEntries(list.map((d) => [d.denom, new BigNumber(d.min_notional)])) as Record<string, BigNumber>
})

// --- Token decimals -------------------------------------------------------------------------------------------------------

const decimalsCache = new Map<string, Promise<number | undefined>>()

/**
 * The decimals in the denom's bank metadata, or undefined when it has none (or 0, which the chain treats as unset). A
 * spot launch with other decimals than the metadata's fails; a perpetual's quote must have them.
 */
export function chainDecimals(denom: string): Promise<number | undefined> {
	let entry = decimalsCache.get(denom)
	if (!entry) {
		entry = lcd<{ metadata: { decimals?: number } }>(`/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=${encodeURIComponent(denom)}`).then(
			({ metadata }) => metadata.decimals || undefined,
			(err: Error) => {
				// "client metadata for denom …": no metadata. Anything else (network) is thrown and retried next time.
				if (/metadata for denom/i.test(err.message)) return undefined
				decimalsCache.delete(denom)
				throw err
			},
		)
		decimalsCache.set(denom, entry)
	}
	return entry
}

// --- Market IDs -------------------------------------------------------------------------------------------------------------

/** The chain writes Peggy denoms with the checksummed address in market IDs (peggytypes.NewPeggyDenomFromString). */
function idDenom(denom: string): string {
	const peggy = /^peggy(0x[0-9a-fA-F]{40})$/.exec(denom)
	return peggy ? `peggy${getAddress(peggy[1]!)}` : denom
}

/** A spot market's ID: keccak256("-SPOT-MARKET-" + base + quote) (exchange types.NewSpotMarketID). */
export const spotMarketId = (base: string, quote: string) => keccak256(toBytes(`-SPOT-MARKET-${idDenom(base)}${idDenom(quote)}`))

/** A perpetual's ID: keccak256("-PERPETUAL-MARKET-" + oracle type + ticker + quote + oracle base + oracle quote). */
export const perpMarketId = (ticker: string, quote: string, oracleType: OracleKind, oracleBase: string, oracleQuote: string) =>
	keccak256(toBytes(`-PERPETUAL-MARKET-${oracleType}${ticker}${idDenom(quote)}${oracleBase}${oracleQuote}`))

// The chain refuses a launch whose market ID exists in any status. The LCD's by-ID query finds active markets only, and
// its lists take one status at a time.
const INACTIVE = ['Paused', 'Demolished', 'Expired'] as const

/** Every spot market ID, any status (about 190 markets). */
const spotIds = cachedFor(async () => {
	const lists = await Promise.all(
		['Active', ...INACTIVE].map((status) => lcd<{ markets: { market_id: string }[] }>(`/injective/exchange/v2/spot/markets?status=${status}`)),
	)
	return new Set(lists.flatMap((l) => l.markets.map((m) => m.market_id.toLowerCase())))
})

/** Derivative market IDs that aren't active (the active list is ~650 KB: active ones are looked up by ID). */
const inactiveDerivativeIds = cachedFor(async () => {
	const lists = await Promise.all(
		INACTIVE.map((status) => lcd<{ markets: { market: { market_id: string } }[] }>(`/injective/exchange/v2/derivative/markets?status=${status}`)),
	)
	return new Set(lists.flatMap((l) => l.markets.map((m) => m.market.market_id.toLowerCase())))
})

export async function spotMarketExists(id: string): Promise<boolean> {
	return (await spotIds()).has(id.toLowerCase())
}

export async function perpMarketExists(id: string): Promise<boolean> {
	const active = lcd(`/injective/exchange/v2/derivative/markets/${id}`).then(
		() => true,
		(err: Error) => {
			if (/market not found/i.test(err.message)) return false
			throw err
		},
	)
	const [isActive, inactive] = await Promise.all([active, inactiveDerivativeIds()])
	return isActive || inactive.has(id.toLowerCase())
}

/** Whether the insurance fund a perpetual needs exists: the chain launches one only with a fund for its market ID. */
export async function insuranceFundExists(marketId: string): Promise<boolean> {
	const { fund } = await lcd<{ fund: unknown }>(`/injective/insurance/v1beta1/insurance_fund/${marketId}`)
	return !!fund
}

// --- Oracle -------------------------------------------------------------------------------------------------------------------

type ProviderPrices = { providerState?: { provider_price_states?: { symbol: string; state: { price: string } }[] }[] }

/**
 * The oracle's current price for a base and quote (quote per base), or undefined when the oracle has none: the chain
 * refuses to launch a perpetual without one. A Provider feed is a symbol (base) of a provider (quote).
 */
export async function oraclePrice(type: OracleKind, base: string, quote: string): Promise<number | undefined> {
	if (type === 'Provider') {
		const { providerState } = await lcd<ProviderPrices>(`/injective/oracle/v1beta1/provider_prices?provider=${encodeURIComponent(quote)}`)
		const price = providerState?.[0]?.provider_price_states?.find((p) => p.symbol === base)?.state.price
		return price === undefined ? undefined : Number(price)
	}
	try {
		const query = `oracle_type=${type}&base=${encodeURIComponent(base)}&quote=${encodeURIComponent(quote)}`
		const { price_pair_state: state } = await lcd<{ price_pair_state: { pair_price: string } | null }>(`/injective/oracle/v1beta1/price?${query}`)
		const price = state ? Number(state.pair_price) : NaN
		return price > 0 ? price : undefined
	} catch (err) {
		// "invalid oracle request: type … base … quote …": the oracle has no such pair.
		if (err instanceof Error && /invalid oracle|not found/i.test(err.message)) return undefined
		throw err
	}
}
