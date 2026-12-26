// Describers for every Injective exchange message that is not an order (orders: exchange-orders.ts), v1beta1 and v2:
// trading-account deposits, withdrawals and transfers, position margin, liquidations, privileged contract calls, stake
// grants, market launches and updates, and the governance-only exchange messages. v2 messages write prices, margins and
// notionals in whole tokens, v1beta1 ones in chain units; coins ({ denom, amount }) are base units in both.
import { ripemd160, sha256 } from 'viem'
import { bech32Encode } from '$lib/bridge/bech32'
import { marketInfo, subaccountOwner, tokenInfo } from './lookups'
import { address, amount, asCoin, badge, code, coin, coins, humanAmount, list, market, obj, rows, str, subaccount, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, MsgSpec, Part, SpecMap, Value } from './types'
import { describePrivileged, privilegedLabel } from './exchange-account-contract'
import {
	describeAdminUpdate,
	describeBatchModification,
	describeBinaryAdminUpdate,
	describeCampaign,
	describeCommunityPoolSpend,
	describeExchangeEnable,
	describeFeeDiscount,
	describeFeeMultipliers,
	describeForcedSettlement,
	describeLaunch,
	describeLaunchProposal,
	describeParamUpdate,
	describePendingPoints,
	describeSwapParams,
	launchTitle,
	type LaunchKind,
} from './exchange-account-markets'
import {
	base64Bytes,
	base64Hex,
	base64Text,
	count,
	derivativeUnits,
	enumWords,
	exchangeEvents,
	HUMAN,
	humanPrice,
	jsonAttr,
	joined,
	num,
	objs,
	pretty,
	quoteAmount,
	row,
	received,
	strs,
	strAttr,
	unsetEnum,
	type Units,
} from './exchange-account-util'

/** Both versions of a message, keyed by type URL. */
function both(name: string, spec: (human: boolean) => MsgSpec): SpecMap {
	return { [`injective.exchange.v1beta1.${name}`]: spec(false), [`injective.exchange.v2.${name}`]: spec(true) }
}

const v2 = (name: string, spec: MsgSpec): SpecMap => ({ [`injective.exchange.v2.${name}`]: spec })

/** A subaccount id, or 'Default' when the message leaves it empty (the sender's default subaccount). */
const subaccountPart = (id: string): Part => (id ? subaccount(id) : value('Default'))

/** A position's market, or 'a market' when the message has none. */
const marketPart = (id: string): Part => (id ? market(id) : value('a market'))

// --- Trading account -------------------------------------------------------------------------------------------------------

function describeDeposit(v: Value): Description {
	const c = asCoin(v.amount)
	const id = str(v, 'subaccount_id')
	const owner = subaccountOwner(id)?.owner
	// A deposit may fund someone else's subaccount: then the sentence names whose.
	const other = owner && owner !== str(v, 'sender')
	return {
		title: 'Deposit',
		summary: [text('Deposit '), c ? coin(c) : value('funds'), ...(other ? [text(' to the trading account of '), address(owner)] : [text(' to trading account')])],
		rows: rows(row('Subaccount', subaccountPart(id))),
	}
}

function describeWithdraw(v: Value): Description {
	const c = asCoin(v.amount)
	return {
		title: 'Withdraw',
		summary: [text('Withdraw '), c ? coin(c) : value('funds'), text(' from trading account')],
		rows: rows(row('Subaccount', subaccountPart(str(v, 'subaccount_id')))),
	}
}

function describeSubaccountTransfer(v: Value): Description {
	const c = asCoin(v.amount)
	return {
		title: 'Subaccount transfer',
		summary: [text('Move '), c ? coin(c) : value('funds'), text(' between subaccounts')],
		rows: rows(row('From', subaccountPart(str(v, 'source_subaccount_id'))), row('To', subaccountPart(str(v, 'destination_subaccount_id')))),
	}
}

function describeExternalTransfer(v: Value): Description {
	const c = asCoin(v.amount)
	const from = str(v, 'source_subaccount_id')
	const to = str(v, 'destination_subaccount_id')
	const owner = subaccountOwner(to)?.owner
	const same = owner && owner === (subaccountOwner(from)?.owner ?? str(v, 'sender'))
	return {
		title: 'Transfer to subaccount',
		summary: same || !owner ? [text('Move '), c ? coin(c) : value('funds'), text(' between subaccounts')] : [text('Transfer '), c ? coin(c) : value('funds'), text(' to '), address(owner)],
		rows: rows(row('From', subaccountPart(from)), row('To', subaccountPart(to))),
	}
}

// --- Positions ---------------------------------------------------------------------------------------------------------------

/** Add or remove margin: v1beta1 amounts are quote base units, v2 whole quote tokens. */
async function describeMargin(v: Value, human: boolean, add: boolean): Promise<Description> {
	const id = str(v, 'market_id')
	const raw = str(v, 'amount')
	const quote = id ? (await marketInfo(id).catch(() => undefined))?.quoteDenom : undefined
	const amt = quote ? quoteAmount(quote, raw, human) : num(raw, 8)
	const from = str(v, 'source_subaccount_id')
	const to = str(v, 'destination_subaccount_id')
	// Adding moves funds from source into the position at destination; removing, the reverse.
	const position = add ? to : from
	const other = add ? from : to
	return {
		title: add ? 'Add margin' : 'Remove margin',
		summary: [text(add ? 'Add ' : 'Remove '), amt, text(add ? ' margin to ' : ' margin from '), marketPart(id)],
		rows: rows(row('Position', subaccountPart(position)), row(add ? 'From' : 'To', other && other !== position && subaccount(other))),
	}
}

/** A derivative order as words: 'Buy 485.55 at 4.79 USDT' (v1beta1 prices converted with `u`). */
function orderParts(order: Value, u: Units, quote: string | undefined): Part[] {
	const info = obj(order, 'order_info')
	const buy = /buy/i.test(str(order, 'order_type'))
	const price = str(info, 'price')
	return [
		badge(buy ? 'Buy' : 'Sell', buy ? 'long' : 'short'),
		text(' '),
		num(str(info, 'quantity'), 8),
		text(' at '),
		quote ? humanAmount(quote, humanPrice(u, price)) : num(humanPrice(u, price), 8),
	]
}

/** What a liquidation did, from the exchange's execution events: the closed position, its payout and PnL. */
function liquidationOutcome(ctx: DescribeContext, subaccountId: string, marketId: string, quote: string | undefined, quoteDecimals: number): DetailRow[] {
	for (const { ev, human } of exchangeEvents(ctx.events, 'EventBatchDerivativeExecution')) {
		if (jsonAttr(ev, 'is_liquidation') !== true || (strAttr(ev, 'market_id') && strAttr(ev, 'market_id') !== marketId)) continue
		const trades = jsonAttr(ev, 'trades')
		for (const t of Array.isArray(trades) ? (trades as Value[]) : []) {
			const sub = str(t, 'subaccount_id')
			if (sub && base64Hex(sub).toLowerCase() !== subaccountId.toLowerCase() && sub.toLowerCase() !== subaccountId.toLowerCase()) continue
			const delta = obj(t, 'position_delta')
			const u = human ? HUMAN : derivativeUnits(false, quoteDecimals)
			const price = humanPrice(u, str(delta, 'execution_price'))
			// The liquidation trades against the position: a sell closes a long.
			const long = delta?.is_long !== true
			const money = (x: string) => (quote ? quoteAmount(quote, x, human) : num(x, 8))
			return rows(
				row('Closed', badge(long ? 'Long' : 'Short', long ? 'long' : 'short'), text(' '), num(str(delta, 'execution_quantity'), 8), text(' at '), quote ? humanAmount(quote, price) : num(price, 8)),
				row('Payout', str(t, 'payout') && money(str(t, 'payout'))),
				row('PnL', str(t, 'pnl') && money(str(t, 'pnl'))),
			)
		}
	}
	return []
}

async function describeLiquidation(v: Value, ctx: DescribeContext, human: boolean): Promise<Description> {
	const id = str(v, 'market_id')
	const sub = str(v, 'subaccount_id')
	const m = id ? await marketInfo(id).catch(() => undefined) : undefined
	const u = human ? HUMAN : derivativeUnits(false, m?.quoteDecimals ?? 0)
	const order = obj(v, 'order')
	const margin = str(order, 'margin')
	return {
		title: 'Liquidate position',
		summary: [text('Liquidate '), subaccountPart(sub), text(' on '), marketPart(id)],
		rows: [
			...(ctx.tx.code === 0 ? liquidationOutcome(ctx, sub, id, m?.quoteDenom, m?.quoteDecimals ?? 0) : []),
			...rows(
				row('Liquidator order', order && (human || m) && orderParts(order, u, m?.quoteDenom)),
				row('Order margin', margin && /[1-9]/.test(margin) && (m ? quoteAmount(m.quoteDenom, margin, human) : num(margin, 8))),
			),
		],
	}
}

async function describeBatchLiquidation(v: Value, ctx: DescribeContext): Promise<Description> {
	const items = await Promise.all(objs(v, 'liquidations').map((l) => describeLiquidation(l, ctx, true)))
	if (items.length === 1) return items[0]
	return {
		title: 'Liquidate positions',
		summary: [text(`Liquidate ${count(items.length, 'position')}`)],
		groups: items.length ? [{ label: 'Positions', items }] : undefined,
	}
}

function describeOffset(v: Value): Description {
	const others = strs(v, 'offsetting_subaccount_ids')
	return {
		title: 'Offset position',
		summary: [text('Offset the position of '), subaccountPart(str(v, 'subaccount_id')), text(' on '), marketPart(str(v, 'market_id'))],
		rows: rows(row('Against', joined(others.map((s) => [subaccount(s)]), ', '))),
	}
}

function describeEmergencySettle(v: Value): Description {
	return {
		title: 'Emergency settle',
		summary: [text('Settle the position of '), subaccountPart(str(v, 'subaccount_id')), text(' on '), marketPart(str(v, 'market_id'))],
	}
}

async function describeCrossMarginLiquidation(v: Value): Promise<Description> {
	const quote = str(v, 'quote_denom')
	const symbol = quote ? (await tokenInfo(quote).catch(() => undefined))?.symbol || quote : ''
	return {
		title: 'Liquidate cross margin',
		summary: [text('Liquidate the cross-margin pool of '), subaccountPart(str(v, 'subaccount_id'))],
		rows: rows(row('Quote token', symbol && value(symbol, { title: quote })), row('RFQ action', str(v, 'rfq_action') && code(str(v, 'rfq_action')))),
	}
}

function describeRiskMode(v: Value): Description {
	const mode = enumWords(str(v, 'mode'), 'RISK_MODE_').toLowerCase()
	return {
		title: 'Set margin mode',
		summary: [text(unsetEnum(str(v, 'mode')) ? 'Reset the margin mode on ' : `Use ${mode} margin on `), marketPart(str(v, 'market_id'))],
		rows: rows(row('Subaccount', subaccountPart(str(v, 'subaccount_id')))),
	}
}

function describeRiskProfile(v: Value): Description {
	const p = obj(v, 'risk_profile')
	const mode = str(p, 'mode')
	const policy = str(p, 'reservation_policy')
	return {
		title: 'Set risk profile',
		summary: [text('Set the risk profile of '), subaccountPart(str(v, 'subaccount_id'))],
		rows: rows(
			row('Mode', mode && !unsetEnum(mode) && value(enumWords(mode, 'RISK_MODE_'))),
			row('Reservation', policy && !unsetEnum(policy) && value(enumWords(policy, 'RESERVATION_POLICY_'))),
			row('Credit line', str(p, 'credit_line_id') && value(str(p, 'credit_line_id'), { mono: true })),
		),
	}
}

// --- Grants and accounts ------------------------------------------------------------------------------------------------------

function describeStakeGrants(v: Value): Description {
	const grants = objs(v, 'grants')
	const one = grants.length === 1 ? grants[0] : undefined
	const amt = (g: Value): Part => amount('inj', str(g, 'amount') || '0')
	const revoke = (g: Value) => !/[1-9]/.test(str(g, 'amount'))
	let summary: Part[]
	if (one && revoke(one)) summary = [text('Revoke the stake grant of '), address(str(one, 'grantee'))]
	else if (one) summary = [text('Grant '), amt(one), text(' of stake to '), address(str(one, 'grantee'))]
	else summary = [text(`Grant stake to ${count(grants.length, 'account')}`)]
	return {
		title: 'Grant stake',
		summary,
		rows: one ? [] : rows(...grants.map((g) => row('Grantee', str(g, 'grantee') && address(str(g, 'grantee')), text(': '), revoke(g) ? value('revoked') : amt(g)))),
	}
}

function describeActivateGrant(v: Value, ctx: DescribeContext): Description {
	const activated = exchangeEvents(ctx.events, 'EventGrantActivation')[0]?.ev
	const amt = strAttr(activated, 'amount')
	return {
		title: 'Activate stake grant',
		summary: [text('Use the stake granted by '), str(v, 'granter') ? address(str(v, 'granter')) : value('another account')],
		rows: rows(row('Activated', amt && amount('inj', amt))),
	}
}

function describeTransferReceivers(v: Value): Description {
	const list = strs(v, 'receivers')
	return {
		title: 'Set transfer receivers',
		summary:
			list.length === 1
				? [text('Let '), address(list[0]), text(' receive stake transfers')]
				: [text(`Let ${count(list.length, 'account')} receive stake transfers`)],
		rows: list.length > 1 ? rows(row('Receivers', joined(list.map((a) => [address(a)]), ', '))) : [],
	}
}

/** The account a public key controls by Cosmos rules (ripemd160 of sha256): where the locked funds sit. */
function cosmosAddressOf(pubKeyBase64: string): string | undefined {
	const key = base64Bytes(pubKeyBase64)
	return key?.length === 33 ? bech32Encode('inj', ripemd160(sha256(key, 'bytes'), 'bytes')) : undefined
}

function describeReclaim(v: Value, ctx: DescribeContext): Description {
	const locked = cosmosAddressOf(str(v, 'lockedAccountPubKey') || str(v, 'locked_account_pub_key'))
	const got = ctx.tx.code === 0 ? received(ctx.events, str(v, 'sender')) : []
	return {
		title: 'Reclaim locked funds',
		summary: [text('Reclaim the funds locked at '), locked ? address(locked) : value('a legacy account')],
		rows: rows(row('Received', got.length > 0 && coins(got))),
	}
}

/** MsgSignData's bytes as text when they are text, base64 otherwise. */
function describeSignData(v: Value): Description {
	const data = str(v, 'data')
	const signer = base64Bytes(str(v, 'signer'))
	return {
		title: 'Sign data',
		summary: [text('Sign a message off-chain')],
		rows: rows(
			row('Signer', signer?.length === 20 && address(bech32Encode('inj', signer))),
			row('Data', data && code(base64Text(data) ?? data)),
		),
	}
}

function describeUpdateParams(v: Value): Description {
	return {
		title: 'Update exchange params',
		summary: [],
		rows: rows(row('Authority', str(v, 'authority') && address(str(v, 'authority'))), row('Params', obj(v, 'params') && code(pretty(v.params)))),
	}
}

const launchSpec = (kind: LaunchKind) => (human: boolean): MsgSpec => ({
	label: launchTitle(kind),
	describe: (v, ctx) => describeLaunch(kind, v, human, ctx.events),
})

/** A governance message carrying a proposal object: described from `proposal`. */
const proposalSpec = (label: string, describe: (p: Value) => Description | Promise<Description>): MsgSpec => ({
	label,
	describe: (v) => describe(obj(v, 'proposal') ?? {}),
})

export const specs: SpecMap = {
	// Trading account.
	...both('MsgDeposit', () => ({ label: 'Deposit', describe: describeDeposit })),
	...both('MsgWithdraw', () => ({ label: 'Withdraw', describe: describeWithdraw })),
	...both('MsgSubaccountTransfer', () => ({ label: 'Subaccount transfer', describe: describeSubaccountTransfer })),
	...both('MsgExternalTransfer', () => ({ label: 'Transfer to subaccount', describe: describeExternalTransfer })),

	// Positions.
	...both('MsgIncreasePositionMargin', (human) => ({ label: 'Add margin', describe: (v) => describeMargin(v, human, true) })),
	...both('MsgDecreasePositionMargin', (human) => ({ label: 'Remove margin', describe: (v) => describeMargin(v, human, false) })),
	...both('MsgLiquidatePosition', (human) => ({ label: 'Liquidate position', describe: (v, ctx) => describeLiquidation(v, ctx, human) })),
	...v2('MsgBatchLiquidatePositions', {
		label: (v) => (list(v, 'liquidations').length === 1 ? 'Liquidate position' : 'Liquidate positions'),
		describe: describeBatchLiquidation,
	}),
	...v2('MsgOffsetPosition', { label: 'Offset position', describe: describeOffset }),
	...both('MsgEmergencySettleMarket', () => ({ label: 'Emergency settle', describe: describeEmergencySettle })),
	...v2('MsgLiquidateCrossMarginPool', { label: 'Liquidate cross margin', describe: describeCrossMarginLiquidation }),
	...v2('MsgUpdateSubaccountMarketRiskMode', { label: 'Set margin mode', describe: describeRiskMode }),
	...v2('MsgUpdateSubaccountRiskProfile', { label: 'Set risk profile', describe: describeRiskProfile }),

	// Contract calls the exchange runs for the sender.
	...both('MsgPrivilegedExecuteContract', () => ({ label: privilegedLabel, describe: describePrivileged })),

	// Rewards, grants, accounts.
	...both('MsgRewardsOptOut', () => ({ label: 'Opt out of rewards', describe: () => ({ title: 'Opt out of rewards', summary: [text('Opt out of trading rewards')] }) })),
	...both('MsgAuthorizeStakeGrants', () => ({ label: 'Grant stake', describe: describeStakeGrants })),
	...both('MsgActivateStakeGrant', () => ({ label: 'Activate stake grant', describe: describeActivateGrant })),
	...v2('MsgSetDelegationTransferReceivers', { label: 'Set transfer receivers', describe: describeTransferReceivers }),
	...both('MsgReclaimLockedFunds', () => ({ label: 'Reclaim locked funds', describe: describeReclaim })),
	...both('MsgSignData', () => ({ label: 'Sign data', describe: describeSignData })),
	...both('MsgSignDoc', () => ({
		label: 'Sign data',
		describe: (v) => ({ ...describeSignData(obj(v, 'value') ?? {}), rows: rows(row('Sign type', str(v, 'sign_type') && value(str(v, 'sign_type'))), ...(describeSignData(obj(v, 'value') ?? {}).rows ?? [])) }),
	})),

	// Market launches: instant (fee paid by the sender), and by governance (v2).
	...both('MsgInstantSpotMarketLaunch', launchSpec('spot')),
	...both('MsgInstantPerpetualMarketLaunch', launchSpec('perp')),
	...both('MsgInstantExpiryFuturesMarketLaunch', launchSpec('futures')),
	...both('MsgInstantBinaryOptionsMarketLaunch', launchSpec('binary')),
	...v2('MsgSpotMarketLaunch', { label: launchTitle('spot'), describe: describeLaunchProposal('spot') }),
	...v2('MsgPerpetualMarketLaunch', { label: launchTitle('perp'), describe: describeLaunchProposal('perp') }),
	...v2('MsgExpiryFuturesMarketLaunch', { label: launchTitle('futures'), describe: describeLaunchProposal('futures') }),
	...v2('MsgBinaryOptionsMarketLaunch', { label: launchTitle('binary'), describe: describeLaunchProposal('binary') }),

	// Market updates: by the market's admin, and by governance (v2).
	...both('MsgUpdateSpotMarket', (human) => ({ label: 'Update spot market', describe: (v) => describeAdminUpdate('spot', v, human) })),
	...both('MsgUpdateDerivativeMarket', (human) => ({ label: 'Update derivative market', describe: (v) => describeAdminUpdate('derivative', v, human) })),
	...both('MsgAdminUpdateBinaryOptionsMarket', (human) => ({ label: 'Update binary market', describe: (v) => describeBinaryAdminUpdate(v, human) })),
	...v2('MsgSpotMarketParamUpdate', proposalSpec('Update spot market', (p) => describeParamUpdate('spot', p))),
	...v2('MsgDerivativeMarketParamUpdate', proposalSpec('Update derivative market', (p) => describeParamUpdate('derivative', p))),
	...v2('MsgBinaryOptionsMarketParamUpdate', proposalSpec('Update binary market', (p) => describeParamUpdate('binary', p))),
	...v2('MsgMarketForcedSettlement', proposalSpec('Settle market', (p) => describeForcedSettlement(p))),
	...both('MsgBatchExchangeModification', (human) => ({ label: 'Update markets', describe: (v) => describeBatchModification(obj(v, 'proposal') ?? {}, human) })),

	// Exchange-wide settings (governance and exchange admins).
	...both('MsgUpdateParams', () => ({ label: 'Update exchange params', describe: describeUpdateParams })),
	...v2('MsgUpdateSwapParams', { label: 'Update swap params', describe: describeSwapParams }),
	...v2('MsgExchangeEnable', proposalSpec('Enable exchange', describeExchangeEnable)),
	...v2('MsgFeeDiscount', proposalSpec('Set fee discounts', describeFeeDiscount)),
	...v2('MsgTradingRewardCampaignLaunch', proposalSpec('Launch reward campaign', (p) => describeCampaign(p, true))),
	...v2('MsgTradingRewardCampaignUpdate', proposalSpec('Update reward campaign', (p) => describeCampaign(p, false))),
	...v2('MsgTradingRewardPendingPointsUpdate', proposalSpec('Update reward points', describePendingPoints)),
	...v2('MsgAtomicMarketOrderFeeMultiplierSchedule', proposalSpec('Set atomic order fees', describeFeeMultipliers)),
	...v2('MsgBatchCommunityPoolSpend', proposalSpec('Community pool spend', describeCommunityPoolSpend)),
	...v2('MsgSetOutflowGuardBlocked', {
		label: (v) => (v.blocked === true ? 'Block outflows' : 'Unblock outflows'),
		describe: (v) => ({ title: v.blocked === true ? 'Block outflows' : 'Unblock outflows', summary: [text(v.blocked === true ? 'Block exchange outflows' : 'Unblock exchange outflows')] }),
	}),
	...v2('MsgActivatePostOnlyMode', {
		label: 'Start post-only mode',
		describe: (v) => ({
			title: 'Start post-only mode',
			summary: [text('Accept only post-only orders'), ...(Number(v.blocks_amount) > 0 ? [text(' for the next '), value(count(Number(v.blocks_amount), 'block'))] : [])],
		}),
	}),
	...v2('MsgCancelPostOnlyMode', { label: 'End post-only mode', describe: () => ({ title: 'End post-only mode', summary: [text('End post-only mode')] }) }),
}
