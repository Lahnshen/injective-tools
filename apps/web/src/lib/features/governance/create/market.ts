// The market launch forms (spot proposal, perpetual proposal, instant spot listing): the values they send, their
// defaults and the chain's rules for them. Plain decimal math (BigNumber), no sdk-ts: market-msgs.ts builds the messages,
// market-data.ts reads the chain.
//
// Units, as verified on mainnet (chain v1.21.1, Dec 2026):
// - Exchange v2 messages (the perpetual proposal, the instant listing) take human values: price ticks and notionals in
//   quote (per base), quantity ticks in base, oracle scale factor 0. The chain stores them as they are.
// - The spot proposal is legacy v1beta1 content (sdk-ts has no v2 builder for it; proposals 708 and 712 used it). It takes
//   the v1 "chain format": price tick × 10^(quoteDecimals − baseDecimals), quantity tick × 10^baseDecimals, notional ×
//   10^quoteDecimals; the chain converts it back to human values when the market launches, and checks both.
// The rules below are the chain's (injective-core v1.21.1, exchange types): ValidateTickSize, ValidateSpotMarketTickSizes,
// ValidateMarginRatio, the launch proposals' ValidateBasic and ValidateMakerWithTakerFeeAndDiscounts.
import { BigNumber } from '@injectivelabs/utils/big-number'
import { USDC_DENOM } from '$lib/injective/config'

/** The oracle types a perpetual can launch with: the ones the chain hasn't deprecated, most used first. */
export const ORACLE_TYPES = ['PythPro', 'ChainlinkDataStreams', 'Provider', 'Pyth', 'SedaFast'] as const
export type OracleKind = (typeof ORACLE_TYPES)[number]

export const ORACLE_LABELS: Record<OracleKind, string> = {
	PythPro: 'Pyth Pro',
	ChainlinkDataStreams: 'Chainlink Data Streams',
	Provider: 'Provider',
	Pyth: 'Pyth',
	SedaFast: 'SEDA Fast',
}

/** Native USDC (CCTP): the quote of every live perpetual and of the newest spot markets. */
export { USDC_DENOM }

/** What oracle_base looks like per oracle type, and the USDC feed (oracle_quote) every live USDC perpetual of that type uses. */
export const ORACLE_HINTS: Record<OracleKind, { base: string; usdcQuote?: string }> = {
	PythPro: { base: 'Feed ID, e.g. 922', usdcQuote: '7' },
	ChainlinkDataStreams: { base: 'Feed ID (0x…)', usdcQuote: '0x00038f83323b6b08116d1614cf33a9bd71ab5e0abf0c9f1b783a74a43e7bd992' },
	Provider: { base: 'Symbol, e.g. PONS/USDC', usdcQuote: 'InjectiveLabs' },
	Pyth: { base: 'Price ID (0x…)' },
	SedaFast: { base: 'Feed ID' },
}

// Fees as percentages, the rest in human units. Fees: maker −0.005% / taker 0.05%, the most common pair among active spot
// markets (78 of 135) and what proposals 493 (perpetual), 708 and 712 (spot) used. The live perpetuals' 0.0001% / 0.0001%
// no longer passes the chain's fee rule (see feeProblem), so it isn't the default.
export const SPOT_DEFAULTS = { makerFeePct: '-0.005', takerFeePct: '0.05' }
export const PERP_DEFAULTS = {
	oracleType: 'PythPro' as OracleKind,
	makerFeePct: '-0.005',
	takerFeePct: '0.05',
	// 201 of 363 live perpetuals: 12× leverage (see defaultReduceMargin for the reduce margin ratio).
	initialMarginRatio: '0.083333',
	maintenanceMarginRatio: '0.05',
	// Every live perpetual: synthetic (RFQ) trades 0.0001%, min notional 1 USDC.
	syntheticFeePct: '0.0001',
	minNotional: '1',
	// The most common cap (110 markets; 65 are uncapped).
	openNotionalCap: '1000000',
}

/** The chain's limits: tick sizes have at most 15 decimals and stay under 1e32; LegacyDec has 18 decimals. */
const TICK_PLACES = 15
const MAX_TICK = new BigNumber('1e32')
const DEC_PLACES = 18
const MIN_MARGIN_RATIO = new BigNumber('0.005')
export const TICKER_MAX = 40

/** What the user typed as a number ('1.5', '.5', '-0.005', '1,000'); undefined when empty or not a plain decimal. */
export function parseDecimal(text: string, { negative = false } = {}): BigNumber | undefined {
	const value = text.trim().replace(/,/g, '')
	const pattern = negative ? /^-?(\d+\.?\d*|\.\d+)$/ : /^(\d+\.?\d*|\.\d+)$/
	return pattern.test(value) ? new BigNumber(value) : undefined
}

/** A plain decimal string (no exponent), for a message or an input. */
export const plain = (v: BigNumber) => v.toFixed()

const places = (v: BigNumber) => v.decimalPlaces() ?? 0
const fitsDec = (v: BigNumber) => places(v) <= DEC_PLACES

/** 10^n, exact for negative n too. */
const pow10 = (n: number) => new BigNumber(`1e${n}`)

/** 1, 10, 0.01…: the only tick sizes the chain accepts. */
const isPowerOfTen = (v: BigNumber) => v.gt(0) && v.eq(pow10(v.e ?? 0))

/** Whether the chain accepts this tick size: a power of ten with at most 15 decimals, under 1e32. */
const validTick = (v: BigNumber) => isPowerOfTen(v) && places(v) <= TICK_PLACES && v.lte(MAX_TICK)

/** The power of ten at or below `v` (v > 0). */
const floorPow10 = (v: BigNumber) => pow10(Math.floor(Math.log10(v.toNumber())))

/** A percentage typed in a form → a rate (0.05 → 0.0005). */
export const pctToRate = (pct: BigNumber) => pct.shiftedBy(-2)

/** "INJ/USDT" for two symbols. */
export const pairTicker = (base: string | undefined, quote: string | undefined) => (base && quote ? `${base}/${quote}` : '')

/** The ticker's length as the chain counts it (bytes). */
const tickerLength = (ticker: string) => new TextEncoder().encode(ticker).length

// --- Defaults from prices --------------------------------------------------------------------------------------------------

/**
 * Tick sizes and a min notional for a market trading near `price` (quote per base), after the live markets: a price tick
 * about 1/10,000 of the price, a quantity tick worth about one quote unit (about $1 against a stablecoin), a notional
 * worth about $1 (`quoteUsd`: the quote's USD price). Undefined where the price isn't known.
 */
export function suggestTicks(price: number | undefined, quoteUsd: number | undefined) {
	const usable = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0
	const clamp = (v: BigNumber) => BigNumber.max(v, pow10(-TICK_PLACES))
	return {
		priceTick: usable(price) ? plain(clamp(floorPow10(new BigNumber(price)).shiftedBy(-4))) : undefined,
		quantityTick: usable(price) ? plain(clamp(floorPow10(new BigNumber(1 / price)))) : undefined,
		minNotional: usable(quoteUsd) ? plain(pow10(Math.round(Math.log10(1 / quoteUsd)))) : undefined,
	}
}

// --- Fees ------------------------------------------------------------------------------------------------------------------

/** The exchange module's fee parameters, and the deepest tier of its fee discount schedule. */
export type FeeRules = { relayerFeeShare: BigNumber; minimalProtocolFee: BigNumber; maxMakerDiscount: BigNumber; maxTakerDiscount: BigNumber }

/** Whether the protocol keeps at least its minimal fee of a trade (exchange ValidateProtocolFeeRate). */
function keepsMinimal(maker: BigNumber, taker: BigNumber, r: FeeRules) {
	const kept = new BigNumber(1).minus(r.relayerFeeShare)
	// With a rebate, the taker's fee pays it; otherwise both fees count.
	const net = maker.lt(0) ? taker.times(kept).plus(maker) : taker.plus(maker).times(kept)
	return net.gte(r.minimalProtocolFee)
}

/**
 * Why the chain would refuse these fee rates (fractions), or undefined. The proposal's own checks: maker in [−1, 1],
 * taker in [0, 1], maker ≤ taker. Then at launch (ValidateMakerWithTakerFeeAndDiscounts): the protocol must keep its
 * minimal fee after relayers take their share, at the nominal rates, at the deepest discount tier's rates (rebates aren't
 * discounted), and when two discounted takers meet.
 */
export function feeProblem(maker: BigNumber | undefined, taker: BigNumber | undefined, rules: FeeRules | undefined): string | undefined {
	if (!maker) return 'Enter a maker fee'
	if (!taker) return 'Enter a taker fee'
	if (maker.abs().gt(1) || taker.gt(1)) return 'Fee above 100%'
	if (taker.lt(0)) return 'Taker fee below 0'
	if (!fitsDec(maker) || !fitsDec(taker)) return 'Fee too precise'
	if (maker.gt(taker)) return 'Maker fee above taker'
	if (!rules) return
	const lowestTaker = taker.times(new BigNumber(1).minus(rules.maxTakerDiscount))
	const lowestMaker = maker.lt(0) ? maker : maker.times(new BigNumber(1).minus(rules.maxMakerDiscount))
	const ok = keepsMinimal(maker, taker, rules) && keepsMinimal(lowestMaker, lowestTaker, rules) && keepsMinimal(lowestTaker, lowestTaker, rules)
	if (!ok) return maker.lt(0) ? 'Rebate too high' : 'Fees too low'
}

/** The fee rule in a sentence, with the chain's current numbers (an InfoTip). */
export function feeRuleText(rules: FeeRules | undefined): string {
	if (!rules) return 'The protocol must keep a minimal fee of every trade after relayers take their share.'
	const pct = (v: BigNumber) => `${v.shiftedBy(2).toFixed()}%`
	const kept = pct(new BigNumber(1).minus(rules.relayerFeeShare))
	return (
		`The maker fee can’t exceed the taker fee, and the protocol must keep ${pct(rules.minimalProtocolFee)} of every ` +
		`trade: (maker + taker) × ${kept}, or taker × ${kept} − rebate with a negative maker fee. The chain checks it ` +
		`with the taker fee cut by the top staking discount (${pct(rules.maxTakerDiscount)}) too.`
	)
}

// --- Spot --------------------------------------------------------------------------------------------------------------------

/** A spot market as the forms describe it, human units: price ticks in quote per base, quantity ticks in base. */
export type SpotMarketValues = {
	ticker: string
	baseDenom: string
	quoteDenom: string
	baseDecimals: number
	quoteDecimals: number
	priceTick: BigNumber
	quantityTick: BigNumber
	minNotional: BigNumber
}

/** Fee rates as fractions (0.0005 = 0.05%). */
export type FeeValues = { makerFee: BigNumber; takerFee: BigNumber }

/** The v1 chain format the spot proposal (legacy v1beta1 content) carries. */
export function spotChainFormat(m: Pick<SpotMarketValues, 'baseDecimals' | 'quoteDecimals' | 'priceTick' | 'quantityTick' | 'minNotional'>) {
	return {
		minPriceTickSize: m.priceTick.shiftedBy(m.quoteDecimals - m.baseDecimals),
		minQuantityTickSize: m.quantityTick.shiftedBy(m.baseDecimals),
		minNotional: m.minNotional.shiftedBy(m.quoteDecimals),
	}
}

/**
 * The smallest price tick the chain takes for these decimals: 1e-15, and for a spot proposal (`legacy`) also what keeps
 * its v1 chain format at 15 decimals or fewer (with an 18-decimal base and a 6-decimal quote: 0.001).
 */
export function minPriceTick(baseDecimals: number, quoteDecimals: number, legacy: boolean): BigNumber {
	const human = pow10(-TICK_PLACES)
	return legacy ? BigNumber.max(human, pow10(baseDecimals - quoteDecimals - TICK_PLACES)) : human
}

/** The smallest quantity tick: one base unit (anything finer can't be settled), and never under 1e-15. */
export const minQuantityTick = (baseDecimals: number) => pow10(-Math.min(baseDecimals, TICK_PLACES))

/** Why this tick size can't be used (a disabled button's label), or undefined. */
function tickProblem(what: 'Price' | 'Quantity', v: BigNumber | undefined, min: BigNumber): string | undefined {
	if (!v || !v.gt(0)) return `Enter a ${what.toLowerCase()} tick`
	if (!isPowerOfTen(v)) return `${what} tick: a power of 10`
	if (v.lt(min)) return `${what} tick too small`
	if (!validTick(v)) return `${what} tick too large`
}

/**
 * Why this spot market can't be sent, or undefined. `legacy`: in a spot proposal (v1 chain format checked too).
 * `notionalFloor`: the least min notional the quote allows (instant listings).
 */
export function spotProblem(m: Partial<SpotMarketValues>, { legacy, notionalFloor }: { legacy: boolean; notionalFloor?: BigNumber }): string | undefined {
	if (!m.baseDenom) return 'Choose a base token'
	if (!m.quoteDenom) return 'Choose a quote token'
	if (m.baseDenom === m.quoteDenom) return 'Choose two tokens'
	if (m.baseDecimals === undefined || m.quoteDecimals === undefined) return 'Unknown token decimals'
	if (!m.ticker?.trim()) return 'Enter a ticker'
	if (tickerLength(m.ticker) > TICKER_MAX) return 'Ticker too long'
	const tick =
		tickProblem('Price', m.priceTick, minPriceTick(m.baseDecimals, m.quoteDecimals, legacy)) ??
		tickProblem('Quantity', m.quantityTick, minQuantityTick(m.baseDecimals))
	if (tick) return tick
	// The smallest fill (one price tick × one quantity tick) must have a notional LegacyDec can hold.
	if (m.priceTick!.times(m.quantityTick!).lt(pow10(-DEC_PLACES))) return 'Ticks too small'
	if (!m.minNotional || !m.minNotional.gt(0)) return 'Enter a min notional'
	if (!fitsDec(m.minNotional)) return 'Min notional too precise'
	if (notionalFloor && m.minNotional.lt(notionalFloor)) return `Min notional ≥ ${plain(notionalFloor)}`
}

// --- Perpetual ---------------------------------------------------------------------------------------------------------------

/** A perpetual market as the form describes it: human units, ratios and fee rates as fractions. */
export type PerpMarketValues = FeeValues & {
	ticker: string
	quoteDenom: string
	oracleType: OracleKind
	oracleBase: string
	oracleQuote: string
	initialMarginRatio: BigNumber
	maintenanceMarginRatio: BigNumber
	reduceMarginRatio: BigNumber
	priceTick: BigNumber
	quantityTick: BigNumber
	minNotional: BigNumber
	syntheticFee: BigNumber
	/** In quote; undefined: no cap. */
	openNotionalCap?: BigNumber
}

/** Why these margin ratios can't be used, or undefined: each in [0.005, 1), maintenance < initial ≤ reduce. */
export function marginProblem(initial: BigNumber | undefined, maintenance: BigNumber | undefined, reduce: BigNumber | undefined): string | undefined {
	if (!initial) return 'Enter an initial margin'
	if (!maintenance) return 'Enter a maintenance margin'
	if (!reduce) return 'Enter a reduce margin'
	if ([initial, maintenance, reduce].some((r) => r.lt(MIN_MARGIN_RATIO))) return 'Margin below 0.005'
	if ([initial, maintenance, reduce].some((r) => r.gte(1))) return 'Margin must be under 1'
	if (![initial, maintenance, reduce].every(fitsDec)) return 'Margin too precise'
	if (!maintenance.lt(initial)) return 'Maintenance ≥ initial'
	if (reduce.lt(initial)) return 'Reduce below initial'
}

/** Why this perpetual can't be sent (margins and fees are checked apart), or undefined. */
export function perpProblem(m: Partial<PerpMarketValues>): string | undefined {
	if (!m.quoteDenom) return 'Choose a quote token'
	if (!m.ticker?.trim()) return 'Enter a ticker'
	if (tickerLength(m.ticker) > TICKER_MAX) return 'Ticker too long'
	if (!m.oracleBase?.trim()) return 'Enter the oracle base'
	if (!m.oracleQuote?.trim()) return 'Enter the oracle quote'
	const floor = pow10(-TICK_PLACES)
	const tick = tickProblem('Price', m.priceTick, floor) ?? tickProblem('Quantity', m.quantityTick, floor)
	if (tick) return tick
	if (!m.minNotional || !m.minNotional.gt(0)) return 'Enter a min notional'
	if (!fitsDec(m.minNotional)) return 'Min notional too precise'
	if (!m.syntheticFee || m.syntheticFee.lt(0) || m.syntheticFee.gt(1) || !fitsDec(m.syntheticFee)) return 'Check the synthetic fee'
	if (m.openNotionalCap && (!m.openNotionalCap.gt(0) || !fitsDec(m.openNotionalCap))) return 'Check the OI cap'
}

/**
 * The reduce margin ratio for an initial margin ratio: three times it, like every live perpetual, to 5 decimals (0.083333
 * → 0.25, as on chain). It must stay under 1, so a high initial margin is used as it is.
 */
export function defaultReduceMargin(initial: BigNumber): BigNumber {
	const triple = initial.times(3).decimalPlaces(5, BigNumber.ROUND_HALF_UP)
	return triple.lt(1) ? triple : initial
}

/** The highest leverage an initial margin ratio allows, to one decimal (0.083333 → 12, 0.181818 → 5.5). */
export const maxLeverage = (initial: BigNumber | undefined) => (initial && initial.gt(0) ? Math.floor(10 / initial.toNumber() + 1e-6) / 10 : undefined)
