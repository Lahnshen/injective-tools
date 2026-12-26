// Exchange proposals in words: markets opened, changed, paused, closed and settled, alone or forty at a time in a batch;
// fee discounts, trading reward campaigns and points, token decimals and smallest order values. Old (v1beta1) exchange
// messages give prices and amounts in base units, newer (v2) ones in human units: everything is turned into human units
// before it's compared or shown.
import { arr, coinsOf, isObj, obj, objs, str, strs, type Value } from './fields'
import { assetName, baseOf, isRealWorld, named, quoteOf } from './markets'
import { emptyPart, OTHER, type Ctx, type Msg, type Part, type Phrase, tensed, unchanged, type Word } from './say'
import type { Change, MarketKind, MarketNow, MarketRef } from './types'
import { addr, amount, cap, clean, day, duration, group, isDecimal, leverage, list, num, pct, plural, sameDec, shiftDec, toHumanAmount, trimDec } from './words'

type Units = 'base' | 'human'

/** One thing a proposal does to the exchange. */
type Op =
	| { op: 'launch'; kind: MarketKind; f: Value; units: Units }
	| { op: 'update'; kind: 'spot' | 'derivative' | 'binary'; f: Value; units: Units }
	| { op: 'settle'; f: Value; units: Units }
	| { op: 'feeDiscount'; f: Value }
	| { op: 'campaign'; launch: boolean; f: Value }
	| { op: 'points'; f: Value }
	| { op: 'enable'; f: Value }
	| { op: 'decimals'; f: Value; auction: boolean }
	| { op: 'minNotional'; f: Value }
	| { op: 'unknown'; name: string }

// Sub-proposals of a batch, by field.
const BATCH: Record<string, (f: Value, units: Units) => Op> = {
	spot_market_launch_proposals: (f, units) => ({ op: 'launch', kind: 'spot', f, units }),
	perpetual_market_launch_proposals: (f, units) => ({ op: 'launch', kind: 'perp', f, units }),
	expiry_futures_market_launch_proposals: (f, units) => ({ op: 'launch', kind: 'futures', f, units }),
	binary_options_market_launch_proposals: (f, units) => ({ op: 'launch', kind: 'binary', f, units }),
	spot_market_param_update_proposals: (f, units) => ({ op: 'update', kind: 'spot', f, units }),
	derivative_market_param_update_proposals: (f, units) => ({ op: 'update', kind: 'derivative', f, units }),
	binary_options_param_update_proposals: (f, units) => ({ op: 'update', kind: 'binary', f, units }),
	market_forced_settlement_proposals: (f, units) => ({ op: 'settle', f, units }),
	trading_reward_campaign_update_proposal: (f) => ({ op: 'campaign', launch: false, f }),
	fee_discount_proposal: (f) => ({ op: 'feeDiscount', f }),
	denom_decimals_update_proposal: (f) => ({ op: 'decimals', f, auction: false }),
	auction_exchange_transfer_denom_decimals_update_proposal: (f) => ({ op: 'decimals', f, auction: true }),
	denom_min_notional_proposal: (f) => ({ op: 'minNotional', f }),
}

const SINGLE: Record<string, (f: Value, units: Units) => Op> = {
	SpotMarketLaunchProposal: BATCH.spot_market_launch_proposals,
	PerpetualMarketLaunchProposal: BATCH.perpetual_market_launch_proposals,
	ExpiryFuturesMarketLaunchProposal: BATCH.expiry_futures_market_launch_proposals,
	BinaryOptionsMarketLaunchProposal: BATCH.binary_options_market_launch_proposals,
	SpotMarketParamUpdateProposal: BATCH.spot_market_param_update_proposals,
	DerivativeMarketParamUpdateProposal: BATCH.derivative_market_param_update_proposals,
	BinaryOptionsMarketParamUpdateProposal: BATCH.binary_options_param_update_proposals,
	MarketForcedSettlementProposal: BATCH.market_forced_settlement_proposals,
	FeeDiscountProposal: (f) => ({ op: 'feeDiscount', f }),
	TradingRewardCampaignLaunchProposal: (f) => ({ op: 'campaign', launch: true, f }),
	TradingRewardCampaignUpdateProposal: (f) => ({ op: 'campaign', launch: false, f }),
	TradingRewardPendingPointsUpdateProposal: (f) => ({ op: 'points', f }),
	ExchangeEnableProposal: (f) => ({ op: 'enable', f }),
	UpdateDenomDecimalsProposal: (f) => ({ op: 'decimals', f, auction: false }),
	DenomMinNotionalProposal: (f) => ({ op: 'minNotional', f }),
}

/** The message types this file puts in words. */
export const EXCHANGE_TYPES = new Set([...Object.keys(SINGLE), 'BatchExchangeModificationProposal', 'MsgBatchExchangeModification'])

/** A batch's own fields that aren't sub-proposals. */
const BATCH_OWN = new Set(['title', 'description', 'sender', 'proposal', '@type'])

function opsOf(msg: Msg): Op[] {
	// Base units in every v1beta1 exchange message; human units from v2 on.
	const units: Units = msg.type.includes('.v1beta1.') ? 'base' : 'human'
	const single = SINGLE[msg.name]
	if (single) return [single(msg.value, units)]
	const batch = msg.name === 'MsgBatchExchangeModification' ? obj(msg.value, 'proposal') : msg.value
	const ops: Op[] = []
	for (const [key, v] of Object.entries(batch)) {
		if (BATCH_OWN.has(key) || v === null || (Array.isArray(v) && !v.length)) continue
		const make = BATCH[key]
		if (!make) ops.push({ op: 'unknown', name: key })
		else for (const f of arr(batch, key).filter(isObj)) ops.push(make(f, units))
	}
	return ops
}

// --- Markets ------------------------------------------------------------------------------------------------------------------

type Market = {
	/** What the rows are grouped by: the ticker. */
	label: string
	kind: MarketKind | undefined
	/** The asset ('TSLA') and what it's priced in ('USDT'). */
	base: string
	quote: string
	baseDecimals: number
	quoteDecimals: number
	known: boolean
}

const KIND_WORD: Record<MarketKind, string> = { spot: 'spot', perp: 'perpetual', futures: 'futures', binary: 'binary options' }

/** "the perpetual market on Tesla shares (TSLA)", "the INJ/USDT spot market". `plainName`: the symbol only. */
function marketNoun(m: Market, plainName = false): string {
	if (!m.known) return 'a market'
	if (m.kind === 'spot' || m.kind === 'binary' || !m.base) return `the ${m.label} ${KIND_WORD[m.kind ?? 'spot']} market`
	return `the ${KIND_WORD[m.kind ?? 'perp']} market on ${plainName ? m.base : named(m.base)}`
}

/** "3 perpetual markets", "3 markets". */
function marketsNoun(ms: Market[], plainName = false): string {
	if (ms.length === 1) return marketNoun(ms[0], plainName)
	const kinds = new Set(ms.map((m) => m.kind))
	const only = kinds.size === 1 ? [...kinds][0] : undefined
	return plural(ms.length, only ? `${KIND_WORD[only]} market` : 'market')
}

async function marketOf(ctx: Ctx, id: string, kind: Op & { op: 'update' | 'settle' }): Promise<Market> {
	const ref: MarketRef | undefined = /^0x[0-9a-fA-F]{64}$/.test(id) ? await ctx.env.market(id).catch(() => undefined) : undefined
	if (!ref) {
		const guess: MarketKind | undefined = kind.op === 'update' ? (kind.kind === 'derivative' ? 'perp' : kind.kind) : undefined
		return { label: `Market ${addr(id)}`, kind: guess, base: '', quote: '', baseDecimals: 0, quoteDecimals: 0, known: false }
	}
	const quote = (await ctx.env.token(ref.quoteDenom).catch(() => undefined))?.symbol || quoteOf(ref.ticker)
	const base = ref.kind === 'spot' && ref.baseDenom ? (await ctx.env.token(ref.baseDenom).catch(() => undefined))?.symbol || baseOf(ref.ticker) : baseOf(ref.ticker)
	// Human-unit messages need no decimals; base-unit ones need the real ones.
	const real = kind.units === 'base'
	return {
		label: clean(ref.ticker, 40),
		kind: ref.kind,
		base,
		quote,
		baseDecimals: real ? baseDecimalsOf(ref.baseDenom, ref.baseDecimals) : ref.baseDecimals,
		quoteDecimals: real ? baseDecimalsOf(ref.quoteDenom, ref.quoteDecimals) : ref.quoteDecimals,
		known: true,
	}
}

// Tokens whose recorded decimals are wrong. Old messages count in a token's real base units, so these need the real
// number: Terra's UST is counted in millionths (uusd), though Injective's lists and its markets say 18.
const REAL_DECIMALS: Record<string, number> = {
	'ibc/B448C0CA358B958301D328CCDC5D5AD642FC30A6D3AE106FF721DB315F3DDE5C': 6,
}

/** The decimals base units are counted in. */
const baseDecimalsOf = (denom: string | undefined, recorded: number) => (denom ? (REAL_DECIMALS[denom] ?? recorded) : recorded)

/** A price, amount or order value in human units, from base units when the message is v1beta1. */
function humanOf(key: string, raw: string, units: Units, m: Pick<Market, 'kind' | 'baseDecimals' | 'quoteDecimals'>): string {
	if (units === 'human' || !isDecimal(raw)) return trimDec(raw)
	const spot = m.kind === 'spot'
	if (key === 'min_price_tick_size' || key === 'settlement_price') return spot ? shiftDec(raw, m.baseDecimals - m.quoteDecimals) : shiftDec(raw, -m.quoteDecimals)
	if (key === 'min_quantity_tick_size') return spot ? shiftDec(raw, -m.baseDecimals) : trimDec(raw)
	if (key === 'min_notional') return shiftDec(raw, -m.quoteDecimals)
	return trimDec(raw)
}

// Fields that need a market's decimals when the message is in base units.
const SCALED = new Set(['min_price_tick_size', 'min_quantity_tick_size', 'min_notional', 'settlement_price'])

const STATUS: Record<string, string> = { Active: 'Open for trading', Paused: 'Paused', Demolished: 'Closed for good', Expired: 'Expired', Suspended: 'Suspended' }

const ORACLES: Record<string, string> = {
	bandibc: 'Band',
	band: 'Band',
	pricefeed: 'Injective price feeders',
	coinbase: 'Coinbase',
	pyth: 'Pyth',
	pythpro: 'Pyth Pro',
	provider: 'a price provider',
	stork: 'Stork',
	chainlink: 'Chainlink',
	chainlinkdatastreams: 'Chainlink',
	uma: 'UMA',
	razor: 'Razor',
	dia: 'DIA',
	api3: 'API3',
	sedafast: 'SEDA Fast',
	seda: 'SEDA',
}

/** The price source as words: "Pyth (0x0a04…0996 / 0x2b89…e53b)", "InjectiveLabs provider (PONS/USDC)". */
export function oracleText(type: string, base: string, quote: string): string {
	const show = (s: string) => (/^(0x)?[0-9a-fA-F]{40,}$/.test(s) ? addr(s) : clean(s, 30))
	if (/^provider$/i.test(type)) return `${clean(quote, 30)} provider (${show(base)})`
	const name = ORACLES[type.toLowerCase()] ?? clean(type, 30)
	return base || quote ? `${name} (${show(base)}/${show(quote)})` : name
}

/** A fee rate: "0.05%", "0.01% rebate" when negative. */
const feeText = (rate: string) => (rate.trim().startsWith('-') ? `${pct(rate.trim().slice(1))} rebate` : pct(rate))

type FieldSpec = { what: string; why?: string; show: (v: string, m: Market) => string; action: Action; word?: Word }

type Action = 'status' | 'rename' | 'priceStep' | 'amountStep' | 'minOrder' | 'leverage' | 'margin' | 'fees' | 'protocolFee' | 'funding' | 'oracle' | 'openCap' | 'other'

/** How each market field reads; keys as normalized by `flatUpdate`. */
const FIELDS: Record<string, FieldSpec> = {
	status: { what: 'Status', show: (v) => STATUS[v] ?? clean(v, 30), action: 'status' },
	ticker: { what: 'Name', show: (v) => clean(v, 40), action: 'rename' },
	initial_margin_ratio: {
		what: 'Most leverage',
		why: 'How many times what they put in traders may hold in positions.',
		show: (v) => leverage(v) ?? pct(v),
		action: 'leverage',
		word: 'leverage',
	},
	maintenance_margin_ratio: {
		what: 'Margin below which positions are liquidated',
		why: 'When the money behind a position falls under this share of its size, the position is closed by force.',
		show: (v) => `${pct(v)} of the position`,
		action: 'margin',
		word: 'liquidation',
	},
	reduce_margin_ratio: { what: 'Margin needed to reduce a position', show: (v) => pct(v), action: 'margin' },
	maker_fee_rate: { what: 'Maker fee', why: 'Paid on orders that wait in the order book until someone trades with them.', show: feeText, action: 'fees', word: 'makerTaker' },
	taker_fee_rate: { what: 'Taker fee', why: 'Paid on orders that trade at once.', show: feeText, action: 'fees', word: 'makerTaker' },
	relayer_fee_share_rate: { what: 'Share of fees paid to the app that sent the order', show: (v) => pct(v), action: 'fees' },
	synthetic_trade_fee_rate: { what: 'Fee on synthetic trades', show: feeText, action: 'fees' },
	has_disabled_minimal_protocol_fee: {
		what: 'Smallest protocol fee',
		why: 'A floor under the fee of every trade.',
		show: (v) => (v === 'True' || v === 'true' ? 'Off' : 'On'),
		action: 'protocolFee',
	},
	min_price_tick_size: { what: 'Smallest price step', why: 'Prices can only move by whole steps of this size.', show: (v, m) => `${num(v)} ${m.quote}`.trim(), action: 'priceStep', word: 'priceStep' },
	min_quantity_tick_size: { what: 'Smallest amount step', why: 'Order amounts are whole steps of this size.', show: (v, m) => `${num(v)} ${m.base}`.trim(), action: 'amountStep' },
	min_notional: { what: 'Smallest order value', why: 'Orders worth less aren’t accepted.', show: (v, m) => `${num(v)} ${m.quote}`.trim(), action: 'minOrder', word: 'minNotional' },
	hourly_funding_rate_cap: {
		what: 'Most funding per hour',
		why: 'The most that buyers or sellers can pay the other side in one hour, as a share of their position.',
		show: (v) => `${pct(v)} an hour`,
		action: 'funding',
		word: 'funding',
	},
	hourly_interest_rate: { what: 'Interest part of funding', show: (v) => `${pct(v)} an hour`, action: 'funding', word: 'funding' },
	funding_impact_notional: { what: 'Order size used to measure funding', show: (v, m) => `${num(v)} ${m.quote}`.trim(), action: 'funding' },
	oracle: { what: 'Price source', why: 'Where the market gets the asset’s real price from.', show: (v) => v, action: 'oracle', word: 'oracle' },
	open_notional_cap: {
		what: 'Cap on all open positions',
		why: 'The most all traders together may hold in this market.',
		show: (v, m) => (v === 'uncapped' ? 'No cap' : `${num(v)} ${m.quote}`.trim()),
		action: 'openCap',
	},
	cross_margin_eligibility: {
		what: 'Usable with cross margin',
		show: (v) => (/INELIGIBLE/.test(v) ? 'No' : /ELIGIBLE/.test(v) ? 'Yes' : clean(v, 30)),
		action: 'other',
	},
	admin: { what: 'Market admin', show: (v) => (v ? addr(v) : 'None'), action: 'other', word: 'marketAdmin' },
	reference_price_gate: { what: 'Price check against a reference price', show: (v) => v, action: 'other' },
}

/** Fields an update sends that mean nothing by themselves. */
const IGNORED = new Set(['@type', 'market_id', 'title', 'description', 'base_decimals', 'quote_decimals', 'oracle_scale_factor'])

/**
 * An update's fields as flat keys with string values (what FIELDS knows), leaving out what it doesn't change. Unknown
 * fields come back in `unknown`.
 */
function flatUpdate(f: Value): { fields: Record<string, string>; unknown: string[] } {
	const out: Record<string, string> = {}
	const unknown: string[] = []
	for (const [key, v] of Object.entries(f)) {
		if (IGNORED.has(key) || v === null || v === undefined || v === '') continue
		if (key === 'HourlyFundingRateCap') out.hourly_funding_rate_cap = String(v)
		else if (key === 'HourlyInterestRate') out.hourly_interest_rate = String(v)
		else if (key === 'oracle_params') {
			if (isObj(v) && str(v, 'oracle_type')) out.oracle = oracleText(str(v, 'oracle_type'), str(v, 'oracle_base'), str(v, 'oracle_quote'))
		} else if (key === 'open_notional_cap') {
			if (isObj(v)) out.open_notional_cap = isObj(v.capped) ? str(v.capped, 'value') : 'uncapped'
		} else if (key === 'admin_info') {
			if (isObj(v)) out.admin = str(v, 'admin')
		} else if (key === 'reference_price_gate_config') {
			if (isObj(v) && !/DISABLED|UNSPECIFIED/.test(str(v, 'reference_price_source'))) out.reference_price_gate = `${num(str(v, 'max_open_deviation_bps'))} basis points over ${duration(Number(str(v, 'reference_window_seconds')))}`
			else if (isObj(v)) out.reference_price_gate = 'Off'
		} else if (key === 'status' || key === 'has_disabled_minimal_protocol_fee' || key === 'cross_margin_eligibility') {
			if (!/^(Unspecified|NoUpdate|CM_ELIGIBILITY_UNSPECIFIED)$/.test(String(v))) out[key] = String(v)
		} else if (key === 'ticker') {
			out.ticker = String(v)
		} else if (FIELDS[key] && (typeof v === 'string' || typeof v === 'number')) out[key] = String(v)
		else unknown.push(key)
	}
	return { fields: out, unknown }
}

type MarketChange = Change & { action: Action; raw: { from?: string; to: string }; key: string }

/** `reopens`: the update says in its own title that it brings the market back. */
type Entry = { market: Market; changes: MarketChange[]; launch?: Op & { op: 'launch' }; settle?: { price?: string }; reopens?: boolean }

const REOPENS = /\b(re-?activat|re-?open|re-?enabl|re-?list|resum|unpaus)/i

/** One market update as rows, compared with the market now while the proposal is open. */
async function updateEntry(ctx: Ctx, op: Op & { op: 'update' }): Promise<{ entry: Entry; complete: boolean }> {
	const id = str(op.f, 'market_id')
	const market = await marketOf(ctx, id, op)
	const now: MarketNow | undefined = ctx.stage === 'open' ? await ctx.env.marketNow(id).catch(() => undefined) : undefined
	const { fields, unknown } = flatUpdate(op.f)
	let complete = unknown.length === 0
	const changes: MarketChange[] = []
	for (const [key, raw] of Object.entries(fields)) {
		const spec = FIELDS[key]
		if (!spec) continue
		if (op.units === 'base' && SCALED.has(key) && !market.known) {
			complete = false
			continue
		}
		const to = humanOf(key, raw, op.units, market)
		const before = now?.[key]
		if (before !== undefined && (isDecimal(before) && isDecimal(to) ? sameDec(before, to) : before === to)) continue
		changes.push({
			what: spec.what,
			...(before !== undefined ? { from: spec.show(before, market) } : {}),
			to: spec.show(to, market),
			...(spec.why ? { why: spec.why } : {}),
			group: market.label,
			action: spec.action,
			raw: { from: before, to },
			key,
		})
	}
	return { entry: { market, changes, reopens: REOPENS.test(str(op.f, 'title')) }, complete }
}

async function settleEntry(ctx: Ctx, op: Op & { op: 'settle' }): Promise<{ entry: Entry; complete: boolean }> {
	const market = await marketOf(ctx, str(op.f, 'market_id'), op)
	const rawPrice = str(op.f, 'settlement_price')
	const price = rawPrice && market.known ? humanOf('settlement_price', rawPrice, op.units, market) : op.units === 'human' && rawPrice ? trimDec(rawPrice) : undefined
	const at = price ? `at ${num(price)} ${market.quote}`.trim() : 'at the market’s price at that moment'
	// A spot market has no positions: settling one pauses it and cancels its orders.
	if (market.kind === 'spot') {
		return {
			entry: { market, changes: [{ what: 'Trading', to: 'Paused; open orders cancelled', group: market.label, action: 'status', raw: { to: 'Paused' }, key: 'status' }] },
			complete: true,
		}
	}
	return {
		entry: {
			market,
			settle: { price },
			changes: [{ what: 'Trading', to: `Ended; positions paid out ${at}`, group: market.label, action: 'status', raw: { to: 'settled' }, key: 'settle' }],
		},
		complete: !rawPrice || !!price,
	}
}

/** A launch as rows: everything it sets is new. */
async function launchEntry(ctx: Ctx, op: Op & { op: 'launch' }): Promise<{ entry: Entry; complete: boolean }> {
	const f = op.f
	const ticker = clean(str(f, 'ticker'), 60)
	const quoteDenom = str(f, 'quote_denom')
	const baseDenom = str(f, 'base_denom')
	const [quoteToken, baseToken] = await Promise.all([
		quoteDenom ? ctx.env.token(quoteDenom).catch(() => undefined) : undefined,
		baseDenom ? ctx.env.token(baseDenom).catch(() => undefined) : undefined,
	])
	// Newer launches carry their decimals; older ones leave 0 and mean the tokens' own.
	const quoteDecimals = Number(str(f, 'quote_decimals')) || baseDecimalsOf(quoteDenom, quoteToken?.decimals ?? 0)
	const baseDecimals = op.kind === 'spot' ? Number(str(f, 'base_decimals')) || baseDecimalsOf(baseDenom, baseToken?.decimals ?? 0) : 0
	const market: Market = {
		label: ticker,
		kind: op.kind,
		base: op.kind === 'spot' ? baseToken?.symbol || baseOf(ticker) : op.kind === 'binary' ? '' : baseOf(ticker),
		quote: quoteToken?.symbol || quoteOf(ticker),
		baseDecimals,
		quoteDecimals,
		known: true,
	}
	// A token nobody lists in an old launch: its steps can't be put in human units.
	const scaled = op.units === 'human' || ((op.kind !== 'spot' || !!baseToken || Number(str(f, 'base_decimals')) > 0) && (!!quoteToken || Number(str(f, 'quote_decimals')) > 0))
	const fields: Record<string, string> = {}
	for (const key of ['initial_margin_ratio', 'maintenance_margin_ratio', 'maker_fee_rate', 'taker_fee_rate', 'min_price_tick_size', 'min_quantity_tick_size', 'min_notional', 'reduce_margin_ratio']) {
		const v = str(f, key)
		if (!v || (key === 'min_notional' && sameDec(v, '0'))) continue
		if (SCALED.has(key) && !scaled) continue
		fields[key] = humanOf(key, v, op.units, market)
	}
	if (str(f, 'oracle_type')) fields.oracle = oracleText(str(f, 'oracle_type'), str(f, 'oracle_base'), str(f, 'oracle_quote'))
	const admin = str(obj(f, 'admin_info'), 'admin') || str(f, 'admin')
	if (admin) fields.admin = admin
	const changes: MarketChange[] = Object.entries(fields).map(([key, to]) => {
		const spec = FIELDS[key]
		return { what: spec.what, to: spec.show(to, market), ...(spec.why ? { why: spec.why } : {}), group: ticker, action: spec.action, raw: { to }, key }
	})
	const expiry = Number(str(f, 'expiry') || str(f, 'expiration_timestamp'))
	if (expiry > 0) changes.push({ what: 'Ends', to: day(expiry * 1000, ctx.env.now()), group: ticker, action: 'other', raw: { to: String(expiry) }, key: 'expiry' })
	const settles = Number(str(f, 'settlement_timestamp'))
	if (settles > 0) changes.push({ what: 'Settles', to: day(settles * 1000, ctx.env.now()), group: ticker, action: 'other', raw: { to: String(settles) }, key: 'settles' })
	return { entry: { market, changes, launch: op }, complete: scaled }
}

// --- Market headline and meaning ------------------------------------------------------------------------------------------

/** What an update does to a market, for counting: one market can do several. */
function actionsOf(e: Entry): string[] {
	if (e.launch) return ['launch']
	if (e.settle) return ['settle']
	const out = new Set<string>()
	for (const c of e.changes) {
		// "Active" reopens only a market known to be closed, or one the update says it reopens: old updates send it for
		// markets that are open already.
		if (c.key === 'status') out.add(c.raw.to === 'Demolished' ? 'close' : c.raw.to === 'Paused' ? 'pause' : c.raw.to === 'Active' && (c.raw.from !== undefined || e.reopens) ? 'reopen' : 'status')
		else out.add(c.action)
	}
	// New margin rules come with a new leverage limit: the headline names the leverage, the rows show both.
	if (out.has('leverage')) out.delete('margin')
	return [...out]
}

// The order actions are named in the headline: what matters most to someone holding a position first. The smallest
// protocol fee comes late: updates that are about something else send it along.
const ORDER = ['launch', 'settle', 'close', 'pause', 'reopen', 'leverage', 'margin', 'fees', 'oracle', 'rename', 'funding', 'priceStep', 'amountStep', 'minOrder', 'openCap', 'protocolFee', 'status', 'other']

function phraseOf(action: string, entries: Entry[], plainName: boolean): Phrase {
	const ms = entries.map((e) => e.market)
	const noun = marketsNoun(ms, plainName)
	const one = entries.length === 1 ? entries[0] : undefined
	const ofNoun = `of ${noun}`
	switch (action) {
		case 'launch':
			return launchPhrase(entries, plainName)
		case 'settle':
			return { verb: ['Settles and closes', 'Settled and closed'], rest: noun }
		case 'close':
			return { verb: ['Closes', 'Closed'], rest: `${noun} for good` }
		case 'pause':
			return { verb: ['Pauses', 'Paused'], rest: `trading on ${noun}` }
		case 'reopen':
			return { verb: ['Reopens', 'Reopened'], rest: noun }
		case 'rename': {
			const to = one?.changes.find((c) => c.key === 'ticker')?.to
			return { verb: ['Renames', 'Renamed'], rest: one && to ? `${noun} to ${to}` : noun }
		}
		case 'leverage': {
			const c = one?.changes.find((c) => c.key === 'initial_margin_ratio')
			if (c?.raw.from && c.raw.to) {
				const up = Number(c.raw.to) < Number(c.raw.from)
				return { verb: up ? ['Raises', 'Raised'] : ['Lowers', 'Lowered'], rest: `the most leverage on ${noun} from ${c.from} to ${c.to}` }
			}
			if (c) return { verb: ['Sets', 'Set', 'set'], rest: `the most leverage on ${noun} to ${c.to}` }
			const tos = new Set(entries.map((e) => e.changes.find((c) => c.key === 'initial_margin_ratio')?.to))
			if (tos.size === 1 && [...tos][0]) return { verb: ['Sets', 'Set', 'set'], rest: `the most leverage on ${noun} to ${[...tos][0]}` }
			return { verb: ['Changes', 'Changed'], rest: `the leverage limits ${ofNoun}` }
		}
		case 'margin':
			return { verb: ['Changes', 'Changed'], rest: `the margin rules ${ofNoun}` }
		case 'fees':
			return { verb: ['Changes', 'Changed'], rest: `the trading fees ${ofNoun}` }
		case 'protocolFee': {
			const off = entries.every((e) => e.changes.some((c) => c.key === 'has_disabled_minimal_protocol_fee' && /true/i.test(c.raw.to)))
			return { verb: off ? ['Turns off', 'Turned off'] : ['Changes', 'Changed'], rest: `the smallest protocol fee on ${noun}` }
		}
		case 'oracle':
			return { verb: ['Changes', 'Changed'], rest: `the price source ${ofNoun}` }
		case 'funding':
			return { verb: ['Changes', 'Changed'], rest: `the funding limit ${ofNoun}` }
		case 'priceStep':
			return { verb: ['Changes', 'Changed'], rest: `the smallest price step ${ofNoun}` }
		case 'amountStep':
			return { verb: ['Changes', 'Changed'], rest: `the smallest amount step ${ofNoun}` }
		case 'minOrder':
			return { verb: ['Changes', 'Changed'], rest: `the smallest order value ${ofNoun}` }
		case 'openCap':
			return { verb: ['Changes', 'Changed'], rest: `the cap on open positions ${ofNoun}` }
		default:
			return { verb: ['Changes', 'Changed'], rest: `settings ${ofNoun}` }
	}
}

function launchPhrase(entries: Entry[], plainName: boolean): Phrase {
	if (entries.length > 1) {
		const kinds = new Set(entries.map((e) => e.market.kind))
		const kind = kinds.size === 1 ? `${KIND_WORD[[...kinds][0] ?? 'spot']} ` : ''
		return { verb: ['Opens', 'Opened'], rest: `${entries.length} new ${kind}markets (${list(entries.map((e) => e.market.label), 4)})` }
	}
	const { market: m, changes } = entries[0]
	const lev = changes.find((c) => c.key === 'initial_margin_ratio')?.to
	const asset = plainName ? m.base : named(m.base)
	if (m.kind === 'spot') return { verb: ['Opens', 'Opened'], rest: `a market to trade ${m.base} for ${m.quote}` }
	if (m.kind === 'binary') return { verb: ['Opens', 'Opened'], rest: `a binary options market: “${m.label}”` }
	if (m.kind === 'futures') {
		const ends = changes.find((c) => c.key === 'expiry')?.to
		return { verb: ['Opens', 'Opened'], rest: `a futures market on ${asset}${ends ? ` that ends on ${ends}` : ''}${lev ? `, with up to ${lev} leverage` : ''}` }
	}
	return { verb: ['Opens', 'Opened'], rest: `a perpetual market on ${asset}${lev ? `, with up to ${lev} leverage` : ''}` }
}

/** The headline's phrases: the two actions that matter most, then "makes other changes" when there's more. */
function marketPhrases(entries: Entry[]): Phrase[][] {
	const by = new Map<string, Entry[]>()
	for (const e of entries) for (const a of actionsOf(e)) by.set(a, [...(by.get(a) ?? []), e])
	const actions = [...by.keys()].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
	const named = actions.map((a) => phraseOf(a, by.get(a)!, false))
	const plain = actions.map((a) => phraseOf(a, by.get(a)!, true))
	const cut = (all: Phrase[], n: number) => [...all.slice(0, n), ...(all.length > n ? [OTHER] : [])]
	return [cut(named, 2), cut(plain, 2), cut(named, 1), cut(plain, 1)].filter((v) => v.length)
}

/**
 * Who a sentence is about: "this market", "these markets", or, when the proposal does something else to the others, "the
 * perpetual market on PONS", "56 of these markets".
 */
function subjectOf(all: Entry[], some: Entry[]): { name: string; one: boolean } {
	if (some.length === all.length) return all.length === 1 ? { name: 'this market', one: true } : { name: 'these markets', one: false }
	return some.length === 1 ? { name: marketNoun(some[0].market, true), one: true } : { name: `${some.length} of these markets`, one: false }
}

function marketMeaning(ctx: Ctx, entries: Entry[]): { meaning: string[]; careful?: string; words: Word[] } {
	const s = ctx.stage
	const meaning: string[] = []
	const words = new Set<Word>()
	let careful: string | undefined
	const actions = new Set(entries.flatMap(actionsOf))
	const about = (action: string) => subjectOf(entries, entries.filter((e) => actionsOf(e).includes(action)))
	const launches = entries.filter((e) => e.launch)
	if (launches.length === 1) {
		const { market: m, changes } = launches[0]
		const lev = changes.find((c) => c.key === 'initial_margin_ratio')?.to
		const asset = assetName(m.base) ?? m.base
		const clock = isRealWorld(m.base) ? ', around the clock' : ''
		if (m.kind === 'spot') {
			meaning.push(tensed(s, `People can buy and sell ${m.base} with ${m.quote} on Injective’s exchange.`, `People could then buy and sell ${m.base} with ${m.quote} on Injective’s exchange.`, `People would have been able to buy and sell ${m.base} with ${m.quote} on Injective’s exchange.`))
			words.add('spot')
		} else if (m.kind === 'binary') {
			meaning.push(tensed(s, 'Traders can bet on whether this happens.', 'Traders could then bet on whether this happened.', 'Traders would have been able to bet on whether this happened.'))
			words.add('binary')
		} else {
			const how = `on ${asset} going up or down${clock}${lev ? ` with up to ${lev} leverage` : ''}, without owning it`
			meaning.push(tensed(s, `Traders can bet ${how}.`, `Traders could then bet ${how}.`, `Traders would have been able to bet ${how}.`))
			words.add(m.kind === 'futures' ? 'futures' : 'perpetual')
			if (lev) words.add('leverage')
		}
	} else if (launches.length > 1) {
		meaning.push(tensed(s, 'Each market can be traded once it passes.', 'Each market could be traded from then on.', 'None of these markets were opened.'))
		if (launches.some((e) => e.market.kind === 'perp')) words.add('perpetual')
	}
	const settled = entries.filter((e) => e.settle)
	if (settled.length) {
		const one = settled.length === 1 ? settled[0] : undefined
		const price = one?.settle?.price ? `at ${num(one.settle.price)} ${one.market.quote}` : undefined
		const who = `Everyone with a position${settled.length === entries.length ? '' : ` on ${about('settle').name}`}`
		meaning.push(
			tensed(
				s,
				`${who} is paid out ${price ?? 'at the market’s price when it takes effect'}, and trading stops.`,
				`${who} was paid out ${price ?? 'at the market’s price at the time'}, and trading stopped.`,
				`${who} would have been paid out ${price ?? 'at the market’s price at the time'}.`,
			),
		)
		careful = 'Open positions are closed by force, whatever their owners want.'
		words.add('settlement')
	}
	if (actions.has('close')) {
		const { name, one } = about('close')
		meaning.push(tensed(s, `${cap(name)} ${one ? 'stops' : 'stop'} trading for good.`, `${cap(name)} stopped trading for good.`, `${cap(name)} would have stopped trading for good.`))
		careful ??= 'This can’t be undone.'
	}
	if (actions.has('pause')) {
		const { name, one } = about('pause')
		const were = one ? 'it was' : 'they were'
		meaning.push(tensed(s, `Nobody can trade on ${name} until ${one ? 'it’s' : 'they’re'} reopened.`, `Nobody could trade on ${name} until ${were} reopened.`, `Nobody would have been able to trade on ${name} until ${were} reopened.`))
	}
	if (actions.has('reopen')) {
		const { name } = about('reopen')
		meaning.push(tensed(s, `People can trade on ${name} again.`, `People could trade on ${name} again.`, `People would have been able to trade on ${name} again.`))
	}
	if (actions.has('leverage')) {
		meaning.push('The most leverage decides how much traders can hold for the money they put in.')
		words.add('leverage')
	}
	if (actions.has('margin') || actions.has('leverage')) {
		const raised = entries.some((e) => e.changes.some((c) => c.key === 'maintenance_margin_ratio' && !!c.raw.from && Number(c.raw.to) > Number(c.raw.from)))
		if (raised) careful ??= 'A higher margin requirement can get positions that are already open liquidated sooner.'
		words.add('liquidation')
	}
	if (actions.has('oracle')) {
		const { name, one } = about('oracle')
		meaning.push(
			tensed(
				s,
				`${cap(name)} ${one ? 'gets its' : 'get their'} prices from a different source; open positions stay as they are.`,
				`${cap(name)} got ${one ? 'its' : 'their'} prices from a different source from then on; open positions stayed as they were.`,
				`${cap(name)} would have got ${one ? 'its' : 'their'} prices from a different source.`,
			),
		)
		words.add('oracle')
	}
	if (actions.has('fees')) {
		meaning.push('Traders pay these fees on every trade.')
		words.add('makerTaker')
	}
	if (actions.has('funding')) {
		meaning.push('Funding is paid between buyers and sellers every hour; this limits how much it can be.')
		words.add('funding')
	}
	if (actions.has('priceStep') || actions.has('amountStep')) {
		// "only" is true only when the steps are all that changes
		const stepsOnly = [...actions].every((a) => a === 'priceStep' || a === 'amountStep')
		const steps = 'how finely prices and amounts can be set.'
		meaning.push(stepsOnly ? tensed(s, `It only changes ${steps}`, `It only changed ${steps}`, `It would only have changed ${steps}`) : tensed(s, `It also changes ${steps}`, `It also changed ${steps}`, `It would also have changed ${steps}`))
		words.add('priceStep')
	}
	if (actions.has('minOrder')) {
		meaning.push('Orders worth less than the smallest order value aren’t accepted.')
		words.add('minNotional')
	}
	if (actions.has('rename')) meaning.push(tensed(s, 'Only the name changes; positions and orders stay as they are.', 'Only the name changed; positions and orders stayed as they were.', 'Only the name would have changed.'))
	if (actions.has('protocolFee')) meaning.push(`${cap(about('protocolFee').name)} may charge less than the exchange’s smallest protocol fee.`)
	if (!launches.length) {
		meaning.push(unchanged(s, `for people who don’t trade ${entries.length === 1 ? 'this market' : 'these markets'}`))
	}
	return { meaning: meaning.slice(0, 4), careful, words: [...words] }
}

async function marketsPart(ctx: Ctx, ops: Op[]): Promise<Part | undefined> {
	const marketOps = ops.filter((o): o is Op & { op: 'launch' | 'update' | 'settle' } => o.op === 'launch' || o.op === 'update' || o.op === 'settle')
	if (!marketOps.length) return
	const built = await Promise.all(
		marketOps.map((o) => (o.op === 'launch' ? launchEntry(ctx, o) : o.op === 'update' ? updateEntry(ctx, o) : settleEntry(ctx, o))),
	)
	const entries = built.map((b) => b.entry).filter((e) => e.changes.length || e.settle || e.launch)
	const part = emptyPart('market', ['the markets keep their settings', 'the markets kept their settings'])
	part.complete = built.every((b) => b.complete)
	if (!entries.length) {
		// Every field it sends is what the markets have already.
		part.phrases = [{ verb: ['Sends', 'Sent'], rest: `settings for ${marketsNoun(built.map((b) => b.entry.market))} that they already have` }]
		part.meaning = [
			tensed(ctx.stage, 'Nothing changes: the markets already have these settings.', 'Nothing changed: the markets already had these settings.', 'Nothing would have changed: the markets already had these settings.'),
		]
		return part
	}
	const onlyFees = entries.every((e) => !e.launch && !e.settle && e.changes.every((c) => c.action === 'fees'))
	if (onlyFees) part.topic = 'fees'
	part.phrasings = marketPhrases(entries)
	part.phrases = part.phrasings[0]
	const { meaning, careful, words } = marketMeaning(ctx, entries)
	part.meaning = meaning
	part.careful = careful
	part.words = words
	if (entries.some((e) => e.market.kind === 'perp') && !words.includes('perpetual') && entries.length <= 3) part.words.push('perpetual')
	// Two markets can share a name (one closed, one opened): each still gets its own band.
	const several = entries.length > 1
	part.changes = entries.flatMap((e) => e.changes.map(({ what, from, to, why, group }) => ({ what, ...(from !== undefined ? { from } : {}), to, ...(why ? { why } : {}), ...(several ? { group } : {}) })))
	// A single market's name goes in the facts when the rows aren't grouped by it.
	if (!several && entries[0]) part.facts.push({ label: 'Market', value: entries[0].market.label })
	return part
}

// --- Fee discounts ---------------------------------------------------------------------------------------------------------

async function feeDiscountPart(ctx: Ctx, op: Op & { op: 'feeDiscount' }): Promise<Part> {
	const schedule = isObj(op.f.schedule) ? (op.f.schedule as Value) : op.f
	const tiers = objs(schedule, 'tier_infos')
	const quotes = await Promise.all(strs(schedule, 'quote_denoms').map(async (d) => (await ctx.env.token(d).catch(() => undefined))?.symbol || addr(d)))
	const days = (Number(str(schedule, 'bucket_count')) * Number(str(schedule, 'bucket_duration'))) / 86_400
	const part = emptyPart('fees', ['fee discounts stay as they are', 'fee discounts stayed as they were'])
	let best = 0
	part.changes = tiers.map((t, i) => {
		const maker = Number(str(t, 'maker_discount_rate'))
		const taker = Number(str(t, 'taker_discount_rate'))
		best = Math.max(best, maker, taker)
		const staked = amount(toHumanAmount(str(t, 'staked_amount'), 18), 'INJ')
		// Volume counts in the quote tokens' base units: every quote token here is a 6-decimal dollar.
		const volume = `$${num(shiftDec(str(t, 'volume') || '0', -6))}`
		// Some schedules write 10^-18 for "none".
		const rate = (key: string) => (Number(str(t, key)) < 1e-9 ? '0%' : pct(str(t, key)))
		const off = rate('maker_discount_rate') === rate('taker_discount_rate') ? `${rate('maker_discount_rate')} off fees` : `${rate('maker_discount_rate')} off maker, ${rate('taker_discount_rate')} off taker fees`
		return { what: `Tier ${i + 1}: stake ${staked} and trade ${volume}`, to: off }
	})
	part.phrases = [{ verb: ['Sets', 'Set', 'set'], rest: `${plural(tiers.length, 'fee discount tier')}, up to ${pct(best)} off trading fees` }]
	part.meaning = [
		`Traders who stake enough INJ and trade enough over ${days > 0 ? duration(days * 86_400) : 'a set time'} pay lower fees.`,
		'Each tier needs both the stake and the trading volume.',
	]
	if (quotes.length) part.facts.push({ label: 'Trading that counts', value: `In ${list(quotes, 6)}` })
	const disqualified = strs(schedule, 'disqualified_market_ids').length
	if (disqualified) part.facts.push({ label: 'Markets left out', value: plural(disqualified, 'market') })
	part.words = ['feeTier', 'staking']
	return part
}

// --- Trading rewards ----------------------------------------------------------------------------------------------------------

type Pool = { start: number; rewards: { denom: string; amount: string }[] }

const poolsOf = (f: Value, key: string): Pool[] => objs(f, key).map((p) => ({ start: Number(str(p, 'start_timestamp')), rewards: coinsOf(p, 'max_campaign_rewards') }))

async function rewardsText(ctx: Ctx, rewards: Pool['rewards']): Promise<string> {
	const parts = await Promise.all(
		rewards.map(async (c) => {
			const t = await ctx.env.token(c.denom).catch(() => undefined)
			return t ? amount(toHumanAmount(c.amount, t.decimals), t.symbol) : `${group(c.amount)} ${addr(c.denom)}`
		}),
	)
	return parts.length ? `Up to ${list(parts)}` : 'Nothing'
}

async function campaignPart(ctx: Ctx, op: Op & { op: 'campaign' }): Promise<Part> {
	const info = obj(op.f, 'campaign_info')
	const pools = op.launch ? poolsOf(op.f, 'campaign_reward_pools') : [...poolsOf(op.f, 'campaign_reward_pools_updates'), ...poolsOf(op.f, 'campaign_reward_pools_additions')]
	const added = op.launch ? pools.length : poolsOf(op.f, 'campaign_reward_pools_additions').length
	const changed = op.launch ? 0 : poolsOf(op.f, 'campaign_reward_pools_updates').length
	const part = emptyPart('rewards', ['the reward campaign stays as it is', 'the reward campaign stayed as it was'])
	const round = Number(str(info, 'campaign_duration_seconds'))
	const roundWord = round === 604_800 ? 'weekly round' : 'round'
	// Totals per token over every round.
	const totals = new Map<string, bigint>()
	for (const p of pools) for (const c of p.rewards) totals.set(c.denom, (totals.get(c.denom) ?? 0n) + BigInt(c.amount))
	const total = await rewardsText(ctx, [...totals].map(([denom, amount]) => ({ denom, amount: String(amount) })))
	if (op.launch) part.phrases = [{ verb: ['Starts', 'Started'], rest: `trading rewards: ${total.replace(/^Up to/, 'up to')} over ${plural(pools.length, roundWord)}` }]
	else if (pools.length)
		part.phrases = [
			{
				verb: ['Changes', 'Changed'],
				rest: `the trading rewards: ${[added && `${plural(added, roundWord)} added`, changed && `${plural(changed, roundWord)} changed`].filter(Boolean).join(', ')}`,
			},
		]
	else part.phrases = [{ verb: ['Changes', 'Changed'], rest: 'the rules of the trading rewards campaign' }]
	part.meaning = [
		'Each round’s rewards are shared among traders by the fees they paid in that round.',
		...(Object.keys(info).length
			? [
					tensed(
						ctx.stage,
						'It also sets which markets and trading count, and which earn more points.',
						'It also set which markets and trading counted, and which earned more points.',
						'It would also have set which markets and trading count, and which earn more points.',
					),
				]
			: []),
	]
	for (const p of pools) part.changes.push({ what: `Round from ${p.start ? day(p.start * 1000, ctx.env.now()) : '?'}`, to: await rewardsText(ctx, p.rewards), group: 'Rewards per round' })
	if (round) part.facts.push({ label: 'Each round lasts', value: duration(round) })
	const boost = obj(info, 'trading_reward_boost_info')
	const boosted = strs(boost, 'boosted_spot_market_ids').length + strs(boost, 'boosted_derivative_market_ids').length
	if (boosted) part.facts.push({ label: 'Markets earning extra points', value: plural(boosted, 'market') })
	const out = strs(info, 'disqualified_market_ids').length
	if (out) part.facts.push({ label: 'Markets that earn no points', value: plural(out, 'market') })
	if (pools.length) part.facts.unshift({ label: 'Total', value: total.replace(/^Up to /, '') })
	part.words = ['rewardPoints']
	return part
}

function pointsPart(ctx: Ctx, op: Op & { op: 'points' }): Part {
	const updates = objs(op.f, 'reward_point_updates')
	const zero = updates.every((u) => sameDec(str(u, 'new_points') || '0', '0'))
	const start = Number(str(op.f, 'pending_pool_timestamp'))
	const round = start ? ` for the round that started ${day(start * 1000, ctx.env.now())}` : ''
	const part = emptyPart('rewards', ['their points stay as they are', 'their points stayed as they were'])
	part.phrases = zero
		? [{ verb: ['Takes away', 'Took away', 'taken away'], rest: `the trading reward points of ${plural(updates.length, 'account')}${round}` }]
		: [{ verb: ['Changes', 'Changed'], rest: `the trading reward points of ${plural(updates.length, 'account')}${round}` }]
	part.meaning = [
		zero
			? tensed(ctx.stage, 'These accounts get no trading rewards for that round, and everyone else’s share grows a little.', 'These accounts got no trading rewards for that round.', 'These accounts would have got no trading rewards for that round.')
			: tensed(ctx.stage, 'These accounts’ share of that round’s rewards changes.', 'These accounts’ share of that round’s rewards changed.', 'These accounts’ share of that round’s rewards would have changed.'),
		unchanged(ctx.stage, 'for anyone else’s own points'),
	]
	if (updates.length <= 10) for (const u of updates) part.changes.push({ what: addr(str(u, 'account_address')), to: `${num(trimDec(str(u, 'new_points') || '0'))} points` })
	else part.facts.push({ label: 'Accounts', value: plural(updates.length, 'account') })
	part.words = ['rewardPoints']
	return part
}

// --- Exchange-wide switches, decimals, smallest order values -------------------------------------------------------------------

function enablePart(ctx: Ctx, op: Op & { op: 'enable' }): Part {
	const kind = (str(op.f, 'exchangeType') || str(op.f, 'exchange_type')).toLowerCase().includes('deriv') ? 'derivatives' : 'spot'
	const part = emptyPart('market', ['trading stays off', 'trading stayed off'])
	part.phrases = [{ verb: ['Turns on', 'Turned on'], rest: `${kind} trading on the exchange` }]
	const start = kind === 'spot' ? 'start trading tokens against each other.' : 'start trading perpetual and futures markets.'
	part.meaning = [tensed(ctx.stage, `People can ${start}`, `People could then ${start}`, `People would have been able to ${start}`)]
	return part
}

async function decimalsPart(ctx: Ctx, op: Op & { op: 'decimals' }): Promise<Part> {
	const list_ = objs(op.f, 'denom_decimals')
	const part = emptyPart('token', ['the exchange keeps its decimals', 'the exchange kept its decimals'])
	for (const d of list_) {
		const t = await ctx.env.token(str(d, 'denom')).catch(() => undefined)
		part.changes.push({ what: t?.symbol || addr(str(d, 'denom')), to: plural(Number(str(d, 'decimals')), 'decimal'), group: op.auction ? 'Decimals for the burn auction' : undefined })
	}
	part.changes = part.changes.map(({ group, ...c }) => (group ? { ...c, group } : c))
	part.phrases = [
		op.auction
			? { verb: ['Tells', 'Told', 'told'], rest: `the burn auction how many decimals ${plural(list_.length, 'token')} have` }
			: { verb: ['Tells', 'Told', 'told'], rest: `the exchange how many decimals ${plural(list_.length, 'token')} have` },
	]
	part.meaning = ['The exchange needs a token’s decimals to read its amounts right.', unchanged(ctx.stage, 'for holders')]
	part.words = ['decimals']
	return part
}

async function minNotionalPart(ctx: Ctx, op: Op & { op: 'minNotional' }): Promise<Part> {
	const items = objs(op.f, 'denom_min_notionals')
	const part = emptyPart('market', ['the smallest order values stay as they are', 'the smallest order values stayed as they were'])
	let removed = 0
	const symbols: string[] = []
	for (const d of items) {
		const t = await ctx.env.token(str(d, 'denom')).catch(() => undefined)
		const v = trimDec(str(d, 'min_notional') || '0')
		if (v === '0') removed++
		const symbol = t?.symbol || addr(str(d, 'denom'))
		symbols.push(symbol)
		// v2 values are in human units of the quote token.
		part.changes.push({ what: `Markets priced in ${symbol}`, to: v === '0' ? 'No minimum' : `${num(v)} ${symbol}`, why: 'Orders worth less aren’t accepted.' })
	}
	const what = `the smallest order value of markets priced in ${items.length <= 3 ? list(symbols, 3) : plural(items.length, 'token')}`
	const single = items.length === 1 && removed === 0 ? ` to ${part.changes[0].to}` : ''
	part.phrases = removed === items.length ? [{ verb: ['Removes', 'Removed'], rest: what }] : [{ verb: ['Sets', 'Set', 'set'], rest: what + single }]
	part.meaning = ['Orders worth less than the smallest order value aren’t accepted.']
	part.words = ['minNotional']
	return part
}

// --- All together ----------------------------------------------------------------------------------------------------------------

/** Every exchange message of a proposal as parts: markets first, then the rest in the order they come. */
export async function exchangeParts(ctx: Ctx, msgs: Msg[]): Promise<Part[]> {
	const ops = msgs.flatMap(opsOf)
	const parts: Part[] = []
	const markets = await marketsPart(ctx, ops)
	if (markets) parts.push(markets)
	for (const op of ops) {
		if (op.op === 'feeDiscount') parts.push(await feeDiscountPart(ctx, op))
		else if (op.op === 'campaign') parts.push(await campaignPart(ctx, op))
		else if (op.op === 'points') parts.push(pointsPart(ctx, op))
		else if (op.op === 'enable') parts.push(enablePart(ctx, op))
		else if (op.op === 'decimals') parts.push(await decimalsPart(ctx, op))
		else if (op.op === 'minNotional') parts.push(await minNotionalPart(ctx, op))
	}
	const unknown = ops.filter((o) => o.op === 'unknown')
	if (unknown.length) {
		if (parts.length) parts[0].complete = false
		else {
			const part = emptyPart('market', ['the exchange stays as it is', 'the exchange stayed as it was'])
			part.phrases = [{ verb: ['Changes', 'Changed'], rest: 'settings of the exchange' }]
			part.complete = false
			parts.push(part)
		}
	}
	if (!parts.length) {
		const part = emptyPart('market', ['the exchange stays as it is', 'the exchange stayed as it was'])
		part.phrases = [{ verb: ['Changes', 'Changed'], rest: 'nothing on the exchange' }]
		part.meaning = ['The proposal carries no exchange changes.']
		parts.push(part)
	}
	return parts
}
