// A legacy proposal's content (gov v1beta1's MsgSubmitProposal, and gov v1's MsgExecLegacyContent that runs one) in
// words. A few dozen content types exist, from Cosmos (text, param change, upgrade, community pool spend), CosmWasm
// (store code) and Injective (market launches and updates, trading rewards, oracle privileges…): the common ones get a
// sentence, every one gets its fields as rows (gov-fields.ts), and exchange tick sizes are converted to human units.
import { blockPath } from '../links'
import { fieldRows, isEmpty } from './gov-fields'
import { marketInfo, tokenInfo } from './lookups'
import { address, asCoins, code, coins, fmtDec, humanAmount, humanizeName, link, list, market, obj, payments, row, rows, shiftDec, str, text, value } from './parts'
import { base64Size, date, json, sumCoins } from './staking-util'
import type { Description, DetailRow, Part, Value } from './types'

/** Titles where the type name doesn't read well on its own ('SpotMarketLaunchProposal' → 'Launch spot market'). */
const TITLES: Record<string, string> = {
	TextProposal: 'Text proposal',
	ParameterChangeProposal: 'Change params',
	SoftwareUpgradeProposal: 'Software upgrade',
	CancelSoftwareUpgradeProposal: 'Cancel upgrade',
	CommunityPoolSpendProposal: 'Spend community pool',
	BatchCommunityPoolSpendProposal: 'Spend community pool',
	StoreCodeProposal: 'Store code',
	BatchStoreCodeProposal: 'Store code',
	StoreAndInstantiateContractProposal: 'Store and instantiate',
	ContractRegistrationRequestProposal: 'Register contract',
	BatchContractRegistrationRequestProposal: 'Register contracts',
	SpotMarketLaunchProposal: 'Launch spot market',
	PerpetualMarketLaunchProposal: 'Launch perpetual market',
	ExpiryFuturesMarketLaunchProposal: 'Launch futures market',
	BinaryOptionsMarketLaunchProposal: 'Launch binary market',
	SpotMarketParamUpdateProposal: 'Update spot market',
	DerivativeMarketParamUpdateProposal: 'Update derivative market',
	BinaryOptionsMarketParamUpdateProposal: 'Update binary market',
	MarketForcedSettlementProposal: 'Force-settle market',
	ExchangeEnableProposal: 'Enable exchange',
	FeeDiscountProposal: 'Set fee discounts',
	TradingRewardCampaignLaunchProposal: 'Launch reward campaign',
	TradingRewardCampaignUpdateProposal: 'Update reward campaign',
	TradingRewardPendingPointsUpdateProposal: 'Update reward points',
	BatchExchangeModificationProposal: 'Modify exchange',
	UpdateDenomDecimalsProposal: 'Update denom decimals',
	DenomMinNotionalProposal: 'Set min notionals',
	ClientUpdateProposal: 'Update IBC client',
	EnableBandIBCProposal: 'Enable Band IBC',
}

/** A content's type name: '/cosmos.gov.v1beta1.TextProposal' → 'TextProposal'. */
export const contentName = (content: Value): string => str(content, '@type').split('.').pop() ?? ''

/** A content type's title, 1–4 words: 'Launch spot market'; unknown ones from their name. */
export const contentTitle = (name: string): string => TITLES[name] ?? humanizeName(name.replace(/Proposal$/, ''))

const isObject = (x: unknown): x is Value => !!x && typeof x === 'object' && !Array.isArray(x)

// --- Exchange tick sizes -------------------------------------------------------------------------------------------------

// Legacy exchange proposals give tick sizes and min notionals in chain units: a spot price in quote base units per base
// base unit, a derivative price in quote base units (quantities in whole units). Converted with the market's decimals.
type Scale = { spot: boolean; baseDenom?: string; quoteDenom: string; baseDecimals: number; quoteDecimals: number }
const TICK_KEYS = ['min_price_tick_size', 'min_quantity_tick_size', 'min_notional']

function tickRows(c: Value, scale: Scale | undefined): DetailRow[] {
	if (!scale) return []
	const [price, quantity, notional] = TICK_KEYS.map((k) => str(c, k))
	const { spot, baseDenom, quoteDenom, baseDecimals: b, quoteDecimals: q } = scale
	return rows(
		row('Min price tick', !isEmpty(price) && value(fmtDec(shiftDec(price, spot ? b - q : -q), 18), { title: price })),
		row(
			'Min quantity tick',
			!isEmpty(quantity) && (spot && baseDenom ? humanAmount(baseDenom, shiftDec(quantity, -b)) : value(fmtDec(quantity, 18), { title: quantity })),
		),
		row('Min notional', !isEmpty(notional) && humanAmount(quoteDenom, shiftDec(notional, -q))),
	)
}

/** A launch proposal's scale: decimals from the proposal when it has them (newer ones do), else from the tokens. */
async function launchScale(c: Value, spot: boolean): Promise<Scale | undefined> {
	const decimals = async (field: string, denom: string) => (Number(c[field]) > 0 ? Number(c[field]) : (await tokenInfo(denom)).decimals)
	const baseDenom = str(c, 'base_denom')
	const quoteDenom = str(c, 'quote_denom')
	if (!quoteDenom || (spot && !baseDenom)) return
	const [baseDecimals, quoteDecimals] = await Promise.all([spot ? decimals('base_decimals', baseDenom) : 0, decimals('quote_decimals', quoteDenom)])
	return { spot, baseDenom, quoteDenom, baseDecimals, quoteDecimals }
}

/** An existing market's scale, from the indexer. Binary options (scaled by their oracle) are left in chain units. */
async function marketScale(id: string): Promise<Scale | undefined> {
	const m = await marketInfo(id)
	if (!m || m.kind === 'binary') return
	return { spot: m.kind === 'spot', baseDenom: m.baseDenom, quoteDenom: m.quoteDenom, baseDecimals: m.baseDecimals, quoteDecimals: m.quoteDecimals }
}

/** The fields as rows, tick sizes converted when the scale is known (in chain units otherwise). */
async function marketRows(c: Value, scale: Scale | undefined, skip: string[]): Promise<DetailRow[]> {
	const fields = await fieldRows(c, [...skip, ...(scale ? TICK_KEYS : [])])
	return [...fields, ...tickRows(c, scale)]
}

const launch =
	(kind: string, spot: boolean): Special =>
	async (c) => {
		const scale = await launchScale(c, spot).catch(() => undefined)
		return {
			summary: [text(`Launch ${kind} market `), value(str(c, 'ticker'))],
			rows: await marketRows(c, scale, ['ticker', 'base_decimals', 'quote_decimals']),
		}
	}

const marketUpdate: Special = async (c) => {
	const id = str(c, 'market_id')
	const scale = await marketScale(id).catch(() => undefined)
	return { summary: [text('Update '), market(id)], rows: await marketRows(c, scale, ['market_id', 'base_decimals', 'quote_decimals']) }
}

// A batch exchange modification bundles sub-proposals of these kinds, without their @type.
const BATCH_PARTS: [key: string, label: string, name: string][] = [
	['spot_market_launch_proposals', 'Spot market launches', 'SpotMarketLaunchProposal'],
	['perpetual_market_launch_proposals', 'Perpetual market launches', 'PerpetualMarketLaunchProposal'],
	['expiry_futures_market_launch_proposals', 'Futures market launches', 'ExpiryFuturesMarketLaunchProposal'],
	['binary_options_market_launch_proposals', 'Binary market launches', 'BinaryOptionsMarketLaunchProposal'],
	['spot_market_param_update_proposals', 'Spot market updates', 'SpotMarketParamUpdateProposal'],
	['derivative_market_param_update_proposals', 'Derivative market updates', 'DerivativeMarketParamUpdateProposal'],
	['binary_options_param_update_proposals', 'Binary market updates', 'BinaryOptionsMarketParamUpdateProposal'],
	['market_forced_settlement_proposals', 'Forced settlements', 'MarketForcedSettlementProposal'],
	['trading_reward_campaign_update_proposal', 'Reward campaign', 'TradingRewardCampaignUpdateProposal'],
	['fee_discount_proposal', 'Fee discounts', 'FeeDiscountProposal'],
	['denom_decimals_update_proposal', 'Denom decimals', 'UpdateDenomDecimalsProposal'],
	['denom_min_notional_proposal', 'Min notionals', 'DenomMinNotionalProposal'],
]

// --- Other contents ----------------------------------------------------------------------------------------------------------

/** A param change's value: JSON on chain ('"50"', '[…]'); a scalar reads as a value, the rest as JSON. */
function paramValue(raw: string): Part {
	try {
		const v: unknown = JSON.parse(raw)
		if (typeof v === 'string') return /^-?\d+(\.\d+)?$/.test(v) ? value(fmtDec(v, 18), { title: v }) : value(v)
		if (typeof v === 'number' || typeof v === 'boolean') return value(String(v))
		return code(json(v))
	} catch {
		return raw.length > 120 ? code(raw) : value(raw)
	}
}

/** Info text: a link when it's one URL, a block when it's long (upgrade infos are often JSON). */
function infoPart(s: string): Part {
	if (/^https?:\/\/\S+$/.test(s)) return link(s, s.replace(/^https?:\/\//, ''))
	return s.length > 120 || s.includes('\n') ? code(s) : value(s)
}

type Parts = Pick<Description, 'summary' | 'rows' | 'groups'>
type Special = (c: Value) => Promise<Parts>

const SPECIAL: Record<string, Special> = {
	TextProposal: async () => ({ summary: [] }),

	ParameterChangeProposal: async (c) => {
		const changes = list(c, 'changes').filter(isObject)
		const named = changes.map((ch) => ({ name: `${str(ch, 'subspace')} ${humanizeName(str(ch, 'key')).toLowerCase()}`, value: paramValue(str(ch, 'value')) }))
		const only = named.length === 1 ? named[0] : undefined
		if (only && only.value.kind !== 'code') return { summary: [text(`Set ${only.name} to `), only.value] }
		return {
			summary: [text(only ? `Change ${only.name}` : `Change ${named.length} params`)],
			rows: named.map((ch) => row(ch.name.charAt(0).toUpperCase() + ch.name.slice(1), ch.value)),
		}
	},

	SoftwareUpgradeProposal: async (c) => {
		const plan = obj(c, 'plan')
		const height = str(plan, 'height')
		const at = date(str(plan, 'time'))
		const when = !isEmpty(height) ? [text(' at block '), link(blockPath(height), fmtDec(height))] : at ? [text(' on '), at] : []
		const info = str(plan, 'info').trim()
		return { summary: [text('Upgrade the chain to '), value(str(plan, 'name')), ...when], rows: rows(row('Info', !!info && infoPart(info))) }
	},

	CancelSoftwareUpgradeProposal: async () => ({ summary: [text('Cancel the planned chain upgrade')] }),

	CommunityPoolSpendProposal: async (c) => ({
		summary: [text('Send '), ...coins(asCoins(c.amount)), text(' from the community pool to '), address(str(c, 'recipient'))],
	}),

	BatchCommunityPoolSpendProposal: async (c) => {
		const spends = list(c, 'proposals').filter(isObject)
		return {
			summary: [text(`Pay ${spends.length} account${spends.length === 1 ? '' : 's'} from the community pool`)],
			rows: rows(row('Total', coins(sumCoins(spends.flatMap((p) => asCoins(p.amount)))))),
			groups: [payments('Payments', spends.map((p) => ({ to: str(p, 'recipient'), coins: asCoins(p.amount) })))],
		}
	},

	StoreCodeProposal: async (c) => ({
		summary: [text('Upload '), value(base64Size(str(c, 'wasm_byte_code'))), text(' of contract code')],
		rows: await fieldRows(c, ['wasm_byte_code']),
	}),

	BatchStoreCodeProposal: async (c) => {
		const codes = list(c, 'proposals').filter(isObject)
		return {
			summary: [text(`Upload ${codes.length} contract code${codes.length === 1 ? '' : 's'}`)],
			groups: [{ label: 'Codes', items: await Promise.all(codes.map((p) => describeContent(p, 'StoreCodeProposal', str(c, 'title')))) }],
		}
	},

	StoreAndInstantiateContractProposal: async (c) => ({
		summary: [text('Upload '), value(base64Size(str(c, 'wasm_byte_code'))), text(' of contract code and instantiate '), value(str(c, 'label'))],
		rows: await fieldRows(c, ['wasm_byte_code', 'label']),
	}),

	SpotMarketLaunchProposal: launch('spot', true),
	PerpetualMarketLaunchProposal: launch('perpetual', false),
	ExpiryFuturesMarketLaunchProposal: launch('futures', false),
	BinaryOptionsMarketLaunchProposal: async (c) => ({
		summary: [text('Launch binary options market '), value(str(c, 'ticker'))],
		rows: await fieldRows(c, ['ticker']),
	}),
	SpotMarketParamUpdateProposal: marketUpdate,
	DerivativeMarketParamUpdateProposal: marketUpdate,
	BinaryOptionsMarketParamUpdateProposal: async (c) => ({
		summary: [text('Update '), market(str(c, 'market_id'))],
		rows: await fieldRows(c, ['market_id']),
	}),
	MarketForcedSettlementProposal: async (c) => ({
		summary: [text('Force-settle '), market(str(c, 'market_id'))],
		rows: await fieldRows(c, ['market_id']),
	}),
	ExchangeEnableProposal: async (c) => ({ summary: [text('Enable '), value(str(c, 'exchangeType').toLowerCase()), text(' trading')] }),

	BatchExchangeModificationProposal: async (c) => {
		const groups = await Promise.all(
			BATCH_PARTS.map(async ([key, label, name]) => {
				const items = (Array.isArray(c[key]) ? (c[key] as unknown[]) : [c[key]]).filter((x): x is Value => isObject(x) && !isEmpty(x))
				return items.length ? { label, items: await Promise.all(items.map((x) => describeContent(x, name, str(c, 'title')))) } : undefined
			}),
		)
		return { summary: [], groups: groups.filter((g) => g !== undefined) }
	},

	ClientUpdateProposal: async (c) => ({
		summary: [
			text('Replace IBC client '),
			value(str(c, 'subject_client_id'), { mono: true }),
			text(' with '),
			value(str(c, 'substitute_client_id'), { mono: true }),
		],
	}),
}

/**
 * A legacy content as a Description. `name` is its type name when it has no @type (a batch's sub-proposals). A batch's
 * items get a 'Title' row when their own title says more than the batch's (`parentTitle`); a top-level content shares
 * its title with the proposal, which shows it.
 */
export async function describeContent(content: Value, name = contentName(content), parentTitle?: string): Promise<Description> {
	const special = SPECIAL[name]
	const parts: Parts = special ? await special(content) : { summary: [], rows: await fieldRows(content) }
	const ownTitle = str(content, 'title').trim()
	const titleRow = parentTitle !== undefined && ownTitle && ownTitle !== '.' && ownTitle !== parentTitle.trim() ? [row('Title', value(ownTitle))] : []
	const all = [...titleRow, ...(parts.rows ?? [])]
	return {
		title: contentTitle(name),
		summary: parts.summary,
		...(all.length ? { rows: all } : {}),
		...(parts.groups?.length ? { groups: parts.groups } : {}),
	}
}
