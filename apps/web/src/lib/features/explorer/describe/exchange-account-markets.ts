// Exchange market administration in words: market launches (instant and by governance), admin and governance market
// updates, forced settlements, and the exchange-wide governance messages (fee discounts, reward campaigns, community
// pool spends, the batch of all of these). v2 messages write prices, quantities and notionals in whole tokens; v1beta1
// ones in chain units, converted here with the tokens' decimals.
import { short } from '$lib/format'
import type { ExplorerEvent } from '../api'
import { marketInfo, tokenInfo, type MarketInfo } from './lookups'
import { address, asCoins, badge, code, coins, fmtDec, market, obj, payments, rows, str, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, Group, Part, Value } from './types'
import {
	HUMAN,
	count,
	date,
	derivativeUnits,
	enumWords,
	exchangeEvents,
	humanPrice,
	humanQuantity,
	isSet,
	joined,
	nonZero,
	num,
	objAttr,
	objs,
	pct,
	pretty,
	quoteAmount,
	row,
	spotUnits,
	strs,
	sumCoins,
	unsetEnum,
	type Units,
} from './exchange-account-util'

export type LaunchKind = 'spot' | 'perp' | 'futures' | 'binary'

const KIND_WORD: Record<LaunchKind, string> = { spot: 'spot', perp: 'perp', futures: 'futures', binary: 'binary' }

export const launchTitle = (kind: LaunchKind) => `Launch ${KIND_WORD[kind]} market`

const symbolOf = async (denom: string) => (denom ? (await tokenInfo(denom).catch(() => undefined))?.symbol || short(denom, 10, 6) : '')

/**
 * v1beta1 units of a derivative market: prices in quote base units; a binary option's scaled by its oracle scale factor
 * (its quote decimals when the indexer reports 0, as it does for markets migrated to v2).
 */
const marketUnits = (m: MarketInfo): Units => derivativeUnits(false, m.kind === 'binary' ? m.oracleScaleFactor || m.quoteDecimals : m.quoteDecimals)

/** A token named by its symbol, the denom on hover. */
const tokenPart = (denom: string, symbol: string): Part => value(symbol, { title: denom })

/** An oracle: its type and its base/quote symbols (hex feed ids shortened, the full id on hover). */
function oracleParts(type: string, base: string, quote: string): Part[] {
	const feed = (s: string) => value(s.length > 16 ? short(s, 8, 6) : s, { mono: s.length > 16, title: s })
	const parts: Part[] = []
	if (type && !unsetEnum(type)) parts.push(badge(type))
	if (base) parts.push(...(parts.length ? [text(' ')] : []), feed(base))
	if (quote) parts.push(text(' / '), feed(quote))
	return parts
}

/** An open interest cap: { capped: { value } } or { uncapped: {} }. */
function capParts(cap: Value | undefined, quoteDenom: string): Part[] {
	if (!cap) return []
	const capped = obj(cap, 'capped')
	if (capped && str(capped, 'value')) return quoteDenom ? [quoteAmount(quoteDenom, str(capped, 'value'), true)] : [num(str(capped, 'value'))]
	return 'uncapped' in cap ? [value('None')] : []
}

/** The admin of a market: the address and its permission bits, when given. */
function adminParts(admin: string, permissions: unknown): Part[] {
	if (!admin) return []
	const bits = typeof permissions === 'number' && permissions > 0 ? [text(' · permissions '), value(String(permissions))] : []
	return [address(admin), ...bits]
}

/** The id of the market an instant launch created, from its MarketUpdate event (matched by ticker). */
function launchedMarket(events: ExplorerEvent[], ticker: string): string {
	for (const name of ['EventSpotMarketUpdate', 'EventPerpetualMarketUpdate', 'EventExpiryFuturesMarketUpdate', 'EventBinaryOptionsMarketUpdate']) {
		for (const { ev } of exchangeEvents(events, name)) {
			const m = objAttr(ev, 'market')
			if (m && str(m, 'ticker') === ticker && str(m, 'market_id')) return str(m, 'market_id')
		}
	}
	return ''
}

/**
 * A market launch: instant (the message's own fields) or by governance (a launch proposal's fields), v2 in whole
 * tokens, v1beta1 in chain units. `events` finds the new market's id (instant launches only).
 */
export async function describeLaunch(kind: LaunchKind, p: Value, human: boolean, events: ExplorerEvent[] = []): Promise<Description> {
	const ticker = str(p, 'ticker')
	const baseDenom = str(p, 'base_denom')
	const quoteDenom = str(p, 'quote_denom')
	const [baseToken, quoteToken] = await Promise.all([
		baseDenom ? tokenInfo(baseDenom).catch(() => undefined) : undefined,
		quoteDenom ? tokenInfo(quoteDenom).catch(() => undefined) : undefined,
	])
	const baseSym = baseToken?.symbol || short(baseDenom, 10, 6)
	const quoteSym = quoteToken?.symbol || short(quoteDenom, 10, 6)

	let units: Units = HUMAN
	if (!human && kind === 'spot') {
		const baseDec = Number(p.base_decimals) || baseToken?.decimals || 0
		const quoteDec = Number(p.quote_decimals) || quoteToken?.decimals || 0
		units = spotUnits(false, baseDec, quoteDec)
	} else if (!human) {
		const scale = kind === 'binary' ? Number(p.oracle_scale_factor) || 0 : 0
		units = derivativeUnits(false, scale || quoteToken?.decimals || 0)
	}

	const id = ticker ? launchedMarket(events, ticker) : ''
	const priceTick = str(p, 'min_price_tick_size')
	const qtyTick = str(p, 'min_quantity_tick_size')
	const adminInfo = obj(p, 'admin_info')
	const oracle =
		kind === 'binary'
			? oracleParts(str(p, 'oracle_type'), str(p, 'oracle_symbol'), str(p, 'oracle_provider'))
			: oracleParts(str(p, 'oracle_type'), str(p, 'oracle_base'), str(p, 'oracle_quote'))

	return {
		title: launchTitle(kind),
		summary: [text(`${launchTitle(kind)} `), value(ticker || 'unnamed')],
		rows: rows(
			row('Market', id && market(id)),
			kind === 'spot' && row('Base token', baseDenom && tokenPart(baseDenom, baseSym)),
			row('Quote token', quoteDenom && tokenPart(quoteDenom, quoteSym)),
			kind !== 'spot' && row('Oracle', oracle),
			kind === 'futures' && row('Expires', date(p.expiry)),
			kind === 'binary' && row('Expires', date(p.expiration_timestamp)),
			kind === 'binary' && row('Settles', date(p.settlement_timestamp)),
			row('Price tick', priceTick && value(`${fmtDec(humanPrice(units, priceTick), 18)} ${quoteSym}`, { title: priceTick })),
			row(
				'Quantity tick',
				qtyTick && (kind === 'spot' ? value(`${fmtDec(humanQuantity(units, qtyTick), 18)} ${baseSym}`, { title: qtyTick }) : num(qtyTick)),
			),
			row('Min notional', nonZero(p, 'min_notional') && quoteDenom && quoteAmount(quoteDenom, str(p, 'min_notional'), human)),
			row('Maker fee', isSet(p, 'maker_fee_rate') && pct(str(p, 'maker_fee_rate'))),
			row('Taker fee', isSet(p, 'taker_fee_rate') && pct(str(p, 'taker_fee_rate'))),
			row('Initial margin', isSet(p, 'initial_margin_ratio') && pct(str(p, 'initial_margin_ratio'))),
			row('Maintenance margin', isSet(p, 'maintenance_margin_ratio') && pct(str(p, 'maintenance_margin_ratio'))),
			row('Reduce margin', nonZero(p, 'reduce_margin_ratio') && pct(str(p, 'reduce_margin_ratio'))),
			row('Open interest cap', capParts(obj(p, 'open_notional_cap'), quoteDenom)),
			row('Cross margin', p.cross_margin_eligible === true && value('Eligible')),
			row('Admin', adminParts(str(p, 'admin') || str(adminInfo, 'admin'), p.admin_permissions ?? adminInfo?.admin_permissions)),
		),
	}
}

// --- Updates -----------------------------------------------------------------------------------------------------------

const STATUS_VERB: Record<string, string> = { Active: 'Activate', Paused: 'Pause', Demolished: 'Demolish', Expired: 'Expire' }

/** 'Update INJ/USDT', 'Pause INJ/USDT'… from a market status change, when there is one. */
function updateSummary(id: string, status: string): Part[] {
	const verb = (!unsetEnum(status) && STATUS_VERB[status]) || 'Update'
	return [text(`${verb} `), id ? market(id) : value('a market')]
}

const statusRow = (status: string) => row('Status', !unsetEnum(status) && !STATUS_VERB[status] && value(enumWords(status)))

/**
 * The rows shared by every governance market update: fees, ticks, notional, ticker, admin (null fields are unchanged).
 * v1beta1 ticks, notionals and prices are chain units, converted with the market's decimals.
 */
async function paramRows(kind: 'spot' | 'derivative' | 'binary', p: Value, human: boolean): Promise<DetailRow[]> {
	const id = str(p, 'market_id')
	const chainNumbers = !human && ['min_price_tick_size', 'min_quantity_tick_size', 'min_notional', 'settlement_price'].some((k) => isSet(p, k))
	// The market only matters for a new min notional, open interest cap or v1beta1 numbers; look it up only then.
	const m = (chainNumbers || isSet(p, 'min_notional') || !!obj(p, 'open_notional_cap')) && id ? await marketInfo(id).catch(() => undefined) : undefined
	const quote = m?.quoteDenom ?? ''
	// Without the market, v1beta1 numbers can't be converted: they show as written.
	let units: Units = HUMAN
	if (!human && m) units = kind === 'spot' ? spotUnits(false, m.baseDecimals, m.quoteDecimals) : marketUnits(m)
	const notional = str(p, 'min_notional')
	const adminInfo = obj(p, 'admin_info')
	const oracle = obj(p, 'oracle_params')
	const minFee = str(p, 'has_disabled_minimal_protocol_fee')
	const crossMargin = str(p, 'cross_margin_eligibility')
	const settlementPrice = str(p, 'settlement_price')
	const pick = (...keys: string[]) => keys.map((k) => str(p, k)).find((s) => s.trim() !== '') ?? ''
	return rows(
		row('Ticker', str(p, 'ticker') && value(str(p, 'ticker'))),
		row('Price tick', isSet(p, 'min_price_tick_size') && num(humanPrice(units, str(p, 'min_price_tick_size')))),
		row('Quantity tick', isSet(p, 'min_quantity_tick_size') && num(humanQuantity(units, str(p, 'min_quantity_tick_size')))),
		row('Min notional', isSet(p, 'min_notional') && (quote ? quoteAmount(quote, notional, human) : num(notional))),
		row('Maker fee', isSet(p, 'maker_fee_rate') && pct(str(p, 'maker_fee_rate'))),
		row('Taker fee', isSet(p, 'taker_fee_rate') && pct(str(p, 'taker_fee_rate'))),
		row('Relayer fee share', isSet(p, 'relayer_fee_share_rate') && pct(str(p, 'relayer_fee_share_rate'))),
		row('Synthetic trade fee', isSet(p, 'synthetic_trade_fee_rate') && pct(str(p, 'synthetic_trade_fee_rate'))),
		row('Initial margin', isSet(p, 'initial_margin_ratio') && pct(str(p, 'initial_margin_ratio'))),
		row('Maintenance margin', isSet(p, 'maintenance_margin_ratio') && pct(str(p, 'maintenance_margin_ratio'))),
		row('Reduce margin', isSet(p, 'reduce_margin_ratio') && pct(str(p, 'reduce_margin_ratio'))),
		// The chain's JSON writes these two in CamelCase.
		row('Hourly interest', pick('hourly_interest_rate', 'HourlyInterestRate') && pct(pick('hourly_interest_rate', 'HourlyInterestRate'))),
		row('Funding cap', pick('hourly_funding_rate_cap', 'HourlyFundingRateCap') && pct(pick('hourly_funding_rate_cap', 'HourlyFundingRateCap'))),
		row('Funding impact notional', isSet(p, 'funding_impact_notional') && num(str(p, 'funding_impact_notional'))),
		row('Oracle', oracle && oracleParts(str(oracle, 'oracle_type'), str(oracle, 'oracle_base') || str(oracle, 'symbol'), str(oracle, 'oracle_quote') || str(oracle, 'provider'))),
		row('Expires', date(p.expiration_timestamp)),
		row('Settles', date(p.settlement_timestamp)),
		row('Settlement price', settlementPrice && num(humanPrice(units, settlementPrice), 8)),
		row('Open interest cap', capParts(obj(p, 'open_notional_cap'), quote)),
		row('Cross margin', !unsetEnum(crossMargin) && value(enumWords(crossMargin, 'CM_ELIGIBILITY_'))),
		row('Minimal protocol fee', !unsetEnum(minFee) && value(minFee === 'True' ? 'Off' : 'On')),
		row('Reference price gate', obj(p, 'reference_price_gate_config') && code(pretty(p.reference_price_gate_config))),
		row('Base decimals', Number(p.base_decimals) > 0 && value(String(p.base_decimals))),
		row('Quote decimals', Number(p.quote_decimals) > 0 && value(String(p.quote_decimals))),
		row('Admin', adminParts(str(p, 'admin') || str(adminInfo, 'admin'), adminInfo?.admin_permissions)),
	)
}

/** A governance market update (spot, derivative or binary options): what changes, in whole tokens. */
export async function describeParamUpdate(kind: 'spot' | 'derivative' | 'binary', p: Value, human = true): Promise<Description> {
	const status = str(p, 'status')
	return {
		title: `Update ${kind} market`,
		summary: updateSummary(str(p, 'market_id'), status),
		rows: [...rows(statusRow(status)), ...(await paramRows(kind, p, human))],
	}
}

/** MsgUpdateSpotMarket / MsgUpdateDerivativeMarket by a market's admin: zero or empty fields are unchanged. */
export async function describeAdminUpdate(kind: 'spot' | 'derivative', v: Value, human: boolean): Promise<Description> {
	const id = str(v, 'market_id')
	const changes = (k: string) => nonZero(v, k)
	let units: Units = HUMAN
	let quote = ''
	// v1beta1 numbers need the market's decimals; v2 ones only need its quote token for the notional.
	if (!human || changes('new_min_notional') || obj(v, 'new_open_notional_cap')) {
		const m = id ? await marketInfo(id).catch(() => undefined) : undefined
		quote = m?.quoteDenom ?? ''
		if (m && !human) units = kind === 'spot' ? spotUnits(false, m.baseDecimals, m.quoteDecimals) : derivativeUnits(false, m.quoteDecimals)
	}
	const crossMargin = str(v, 'cross_margin_eligibility')
	return {
		title: `Update ${kind} market`,
		summary: [text('Update '), id ? market(id) : value('a market')],
		rows: rows(
			row('Ticker', str(v, 'new_ticker') && value(str(v, 'new_ticker'))),
			row('Price tick', changes('new_min_price_tick_size') && num(humanPrice(units, str(v, 'new_min_price_tick_size')))),
			row('Quantity tick', changes('new_min_quantity_tick_size') && num(humanQuantity(units, str(v, 'new_min_quantity_tick_size')))),
			row(
				'Min notional',
				changes('new_min_notional') && (quote ? quoteAmount(quote, str(v, 'new_min_notional'), human) : num(str(v, 'new_min_notional'))),
			),
			row('Initial margin', changes('new_initial_margin_ratio') && pct(str(v, 'new_initial_margin_ratio'))),
			row('Maintenance margin', changes('new_maintenance_margin_ratio') && pct(str(v, 'new_maintenance_margin_ratio'))),
			row('Reduce margin', changes('new_reduce_margin_ratio') && pct(str(v, 'new_reduce_margin_ratio'))),
			row('Open interest cap', capParts(obj(v, 'new_open_notional_cap'), quote)),
			row('Cross margin', !unsetEnum(crossMargin) && value(enumWords(crossMargin, 'CM_ELIGIBILITY_'))),
			row('Reference price gate', obj(v, 'new_reference_price_gate_config') && code(pretty(v.new_reference_price_gate_config))),
		),
	}
}

/** MsgAdminUpdateBinaryOptionsMarket: settle, demolish or reschedule a binary options market. */
export async function describeBinaryAdminUpdate(v: Value, human: boolean): Promise<Description> {
	const id = str(v, 'market_id')
	const status = str(v, 'status')
	let price = str(v, 'settlement_price')
	if (price && !human) {
		const m = id ? await marketInfo(id).catch(() => undefined) : undefined
		price = m ? humanPrice(marketUnits(m), price) : price
	}
	const summary = price
		? [text('Settle '), id ? market(id) : value('a market'), text(' at '), num(price, 8)]
		: updateSummary(id, status)
	return {
		title: 'Update binary market',
		summary,
		rows: rows(
			row('Status', !unsetEnum(status) && value(enumWords(status))),
			row('Expires', date(v.expiration_timestamp)),
			row('Settles', date(v.settlement_timestamp)),
		),
	}
}

/** A governance forced settlement: at a price (v1beta1: chain units), or at the oracle price when none is given. */
export async function describeForcedSettlement(p: Value, human = true): Promise<Description> {
	const id = str(p, 'market_id')
	let price = str(p, 'settlement_price')
	if (price && !human) {
		const m = id ? await marketInfo(id).catch(() => undefined) : undefined
		if (m) price = humanPrice(m.kind === 'spot' ? spotUnits(false, m.baseDecimals, m.quoteDecimals) : marketUnits(m), price)
	}
	return {
		title: 'Settle market',
		summary: [text('Settle '), id ? market(id) : value('a market'), ...(price ? [text(' at '), num(price, 8)] : [text(' at the oracle price')])],
	}
}

// --- Exchange-wide governance --------------------------------------------------------------------------------------------

export function describeExchangeEnable(p: Value): Description {
	const type = str(p, 'exchange_type')
	const which = /spot/i.test(type) ? 'spot' : /deriv/i.test(type) ? 'derivatives' : ''
	return { title: 'Enable exchange', summary: [text(which ? `Enable ${which} trading` : 'Enable the exchange')] }
}

export function describeFeeDiscount(p: Value): Description {
	const schedule = obj(p, 'schedule')
	const tiers = objs(schedule, 'tier_infos')
	return {
		title: 'Set fee discounts',
		summary: [text(tiers.length ? `Set the fee discount schedule (${count(tiers.length, 'tier')})` : 'Set the fee discount schedule')],
		rows: rows(row('Schedule', schedule && code(pretty(schedule)))),
	}
}

/** Reward pools: when each starts and its maximum rewards. */
const poolRows = (label: string, pools: Value[]) => pools.map((pool) => row(label, date(pool.start_timestamp), text(': '), coins(asCoins(pool.max_campaign_rewards))))

export function describeCampaign(p: Value, launch: boolean): Description {
	const info = obj(p, 'campaign_info')
	const days = Number(info?.campaign_duration_seconds) / 86_400
	return {
		title: launch ? 'Launch reward campaign' : 'Update reward campaign',
		summary: [text(launch ? 'Launch a trading reward campaign' : 'Update the trading reward campaign')],
		rows: rows(
			row('Duration', days > 0 && value(count(Math.round(days * 100) / 100, 'day'))),
			...poolRows('Reward pool', objs(p, 'campaign_reward_pools')),
			...poolRows('Added pool', objs(p, 'campaign_reward_pools_additions')),
			...poolRows('Updated pool', objs(p, 'campaign_reward_pools_updates')),
			row('Campaign', info && code(pretty(info))),
		),
	}
}

export function describePendingPoints(p: Value): Description {
	const updates = objs(p, 'reward_point_updates')
	return {
		title: 'Update reward points',
		summary: [text(`Update the trading reward points of ${count(updates.length, 'account')}`)],
		rows: rows(
			row('Pool', date(p.pending_pool_timestamp)),
			...updates.map((u) => row('Points', str(u, 'account_address') && address(str(u, 'account_address')), text(': '), num(str(u, 'new_points'), 8))),
		),
	}
}

export function describeFeeMultipliers(p: Value): Description {
	const list = objs(p, 'market_fee_multipliers')
	return {
		title: 'Set atomic order fees',
		summary: [text(`Set atomic order fee multipliers on ${count(list.length, 'market')}`)],
		rows: rows(...list.map((m) => row('Market', str(m, 'market_id') && market(str(m, 'market_id')), text(': '), value(`${fmtDec(str(m, 'fee_multiplier'))}x`)))),
	}
}

export function describeCommunityPoolSpend(p: Value): Description {
	const spends = objs(p, 'proposals')
	const total = sumCoins(spends.flatMap((s) => asCoins(s.amount)))
	return {
		title: 'Community pool spend',
		summary: [text('Pay '), ...(total.length ? coins(total) : [text('nothing')]), text(` from the community pool to ${count(spends.length, 'recipient')}`)],
		rows: rows(row('Title', str(p, 'title') && value(str(p, 'title')))),
		groups: [payments('Payments', spends.map((s) => ({ to: str(s, 'recipient'), coins: asCoins(s.amount) })))],
	}
}

/** Minimum notionals per quote token, one row per token (a zero removes the token's entry). */
async function describeDenomMinNotionals(p: Value): Promise<Description> {
	const list = objs(p, 'denom_min_notionals')
	const symbols = await Promise.all(list.map((d) => symbolOf(str(d, 'denom'))))
	return {
		title: 'Set min notionals',
		summary: [text(`Set the minimum notional of ${count(list.length, 'token')}`)],
		rows: rows(
			...list.map((d, i) =>
				row(symbols[i] || 'Token', nonZero(d, 'min_notional') ? quoteAmount(str(d, 'denom'), str(d, 'min_notional'), true) : value('None (removed)', { title: str(d, 'denom') })),
			),
		),
	}
}

/** Decimals the burn auction uses for exchange fee tokens. */
async function describeDenomDecimals(p: Value): Promise<Description> {
	const list = objs(p, 'denom_decimals')
	const symbols = await Promise.all(list.map((d) => symbolOf(str(d, 'denom'))))
	return {
		title: 'Set auction decimals',
		summary: [text(`Set the auction decimals of ${count(list.length, 'token')}`)],
		rows: rows(...list.map((d, i) => row(symbols[i] || 'Token', value(String(d.decimals ?? ''))))),
	}
}

/** One group of a batch, when it has items. */
async function group(label: string, list: Value[], each: (p: Value) => Description | Promise<Description>): Promise<Group | undefined> {
	return list.length ? { label, items: await Promise.all(list.map(each)) } : undefined
}

/** MsgBatchExchangeModification: every change of a governance batch, grouped by kind. */
export async function describeBatchModification(p: Value, human: boolean): Promise<Description> {
	const spotUpdates = objs(p, 'spot_market_param_update_proposals')
	const derivativeUpdates = objs(p, 'derivative_market_param_update_proposals')
	const binaryUpdates = objs(p, 'binary_options_param_update_proposals')
	const launches = [
		...objs(p, 'spot_market_launch_proposals'),
		...objs(p, 'perpetual_market_launch_proposals'),
		...objs(p, 'expiry_futures_market_launch_proposals'),
		...objs(p, 'binary_options_market_launch_proposals'),
	]
	const settlements = objs(p, 'market_forced_settlement_proposals')
	const campaign = obj(p, 'trading_reward_campaign_update_proposal')
	const feeDiscount = obj(p, 'fee_discount_proposal')
	const decimals = obj(p, 'auction_exchange_transfer_denom_decimals_update_proposal')
	const minNotionals = obj(p, 'denom_min_notional_proposal')

	const groups = (
		await Promise.all([
			group('Spot market updates', spotUpdates, (u) => describeParamUpdate('spot', u, human)),
			group('Derivative market updates', derivativeUpdates, (u) => describeParamUpdate('derivative', u, human)),
			group('Binary market updates', binaryUpdates, (u) => describeParamUpdate('binary', u, human)),
			group('Spot market launches', objs(p, 'spot_market_launch_proposals'), (l) => describeLaunch('spot', l, human)),
			group('Perp market launches', objs(p, 'perpetual_market_launch_proposals'), (l) => describeLaunch('perp', l, human)),
			group('Futures market launches', objs(p, 'expiry_futures_market_launch_proposals'), (l) => describeLaunch('futures', l, human)),
			group('Binary market launches', objs(p, 'binary_options_market_launch_proposals'), (l) => describeLaunch('binary', l, human)),
			group('Forced settlements', settlements, (f) => describeForcedSettlement(f, human)),
			group('Other changes', [campaign, feeDiscount, decimals, minNotionals].filter((x): x is Value => !!x), (x) =>
				x === campaign ? describeCampaign(x, false) : x === feeDiscount ? describeFeeDiscount(x) : x === decimals ? describeDenomDecimals(x) : describeDenomMinNotionals(x),
			),
		])
	).filter((g): g is Group => !!g)

	// The sentence counts what changes: 'Update 95 markets and settle 56 markets'.
	const updates = spotUpdates.length + derivativeUpdates.length + binaryUpdates.length
	const clauses: Part[][] = []
	if (updates) clauses.push([text(`update ${count(updates, 'market')}`)])
	if (launches.length) clauses.push([text(`launch ${count(launches.length, 'market')}`)])
	if (settlements.length) clauses.push([text(`settle ${count(settlements.length, 'market')}`)])
	if (minNotionals) clauses.push([text('set minimum notionals')])
	if (feeDiscount) clauses.push([text('set fee discounts')])
	if (campaign) clauses.push([text('update the reward campaign')])
	if (decimals) clauses.push([text('set auction decimals')])
	const sentence = joined(clauses)
	const first = sentence[0]
	if (first?.kind === 'text') sentence[0] = text(first.text.charAt(0).toUpperCase() + first.text.slice(1))

	return {
		title: 'Update markets',
		summary: sentence.length ? sentence : [text('Change nothing on the exchange')],
		rows: rows(row('Title', str(p, 'title') && value(str(p, 'title')))),
		groups,
	}
}

/** MsgUpdateSwapParams: which markets the exchange's swap path may use. */
export function describeSwapParams(v: Value): Description {
	const params = obj(v, 'swap_params')
	const markets = strs(params, 'allowed_markets')
	const enabled = params?.enabled === true
	return {
		title: 'Update swap params',
		summary: [text(enabled ? `Allow swaps on ${count(markets.length, 'market')}` : 'Turn off exchange swaps')],
		rows: rows(row('Markets', joined(markets.map((m) => [market(m)]), ', '))),
	}
}

/** The governance messages that carry a market launch proposal (v2 only). */
export const describeLaunchProposal = (kind: LaunchKind) => (v: Value, ctx: DescribeContext) => describeLaunch(kind, obj(v, 'proposal') ?? {}, true, ctx.events)
