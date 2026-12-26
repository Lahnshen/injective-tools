// Protocol calls with a clear human meaning: swaps (Helix's swap contract and its clones, Choice's aggregator and
// router, any Terraswap-style pair, Choice CLMM pools), TrueCurrent RFQ fills, lending (Hydro Lending, Neptune), Hydro
// liquid staking, Community BuyBack, and the spot grid bots that are among the chain's busiest callers. Shapes come from
// this app's own integrations (features/swap, rfq, lend, liquid, buyback) and docs/research.
import { wasmQuery } from '$lib/injective/rpc'
import { tokenOf } from '$lib/tokens/tokens.svelte'
import type { Coin, ExplorerEvent } from '../api'
import { BUYBACK, HYDRO, HYDRO_LOAN, NEPTUNE_MARKET } from './contracts'
import { baseSymbol, marketInfo, tokenInfo } from './lookups'
import { address, amount, coin, coins, fmtDec, humanAmount, id, market, price, row, rows, shiftDec, subaccount, text, value } from './parts'
import type { DetailRow, Group, Part, Value } from './types'
import {
	type Call,
	type Known,
	assetDenom,
	attr,
	count,
	humanizeKey,
	isAmount,
	isStr,
	known,
	parseJson,
	received,
	tokenDenom,
	wasmEvents,
	wholeUnits,
} from './wasm-call'

const isObject = (v: unknown): v is Value => !!v && typeof v === 'object' && !Array.isArray(v)

/** A { kind: { …fields } } enum value as its kind and fields. */
function variant(v: unknown): [string, Value] | undefined {
	if (!isObject(v)) return
	const keys = Object.keys(v)
	return keys.length === 1 && isObject(v[keys[0]]) ? [keys[0], v[keys[0]] as Value] : undefined
}

/** A decimal that isn't a token amount (price, quantity, ratio), for reading; the exact string on hover. */
const dec = (s: string) => value(fmtDec(s), { title: s })

/** A token's symbol for a sentence that names no amount; the denom's placeholder when the lookup fails. */
const symbolOf = async (denom: string) => (await tokenInfo(denom).catch(() => tokenOf(denom))).symbol

/** A ratio ('0.005') as a percentage ('0.5%'). */
const pct = (s: string) => value(`${fmtDec(shiftDec(s, 2))}%`, { title: s })

/** The coins the sender received, as a row (left out when none). */
function receivedRow(call: Call, events: ExplorerEvent[]): DetailRow | false {
	const got = received(events, call.sender)
	return got.length > 0 && row('Received', coins(got))
}

// --- Swaps ---------------------------------------------------------------------------------------------------------------

type SwapOutcome = { got?: Coin; refund?: Coin; fee?: Coin }

/**
 * What a swap returned, from the called contract's own events: Helix's atomic_swap_execution and Choice's
 * aggregator_swap name the final amount (and Helix the refund); a Terraswap-style pair's `swap` action its return and
 * commission (paid in the asked token).
 */
function swapOutcome(events: ExplorerEvent[], contract: string): SwapOutcome {
	for (const e of wasmEvents(events, contract)) {
		const finalDenom = attr(e, 'swap_final_denom')
		const finalAmount = attr(e, 'swap_final_amount')
		if (finalDenom && isAmount(finalAmount)) {
			const refund = wholeUnits(attr(e, 'refund_amount') || '0')
			const input = attr(e, 'swap_input_denom')
			return {
				got: { denom: tokenDenom(finalDenom), amount: wholeUnits(finalAmount) },
				refund: input && /^\d+$/.test(refund) && BigInt(refund) > 0n ? { denom: tokenDenom(input), amount: refund } : undefined,
			}
		}
		const ask = attr(e, 'ask_asset')
		if (attr(e, 'action') === 'swap' && ask && isAmount(attr(e, 'return_amount'))) {
			const fee = attr(e, 'commission_amount')
			return {
				got: { denom: tokenDenom(ask), amount: wholeUnits(attr(e, 'return_amount')) },
				fee: isAmount(fee) && /[1-9]/.test(fee) ? { denom: tokenDenom(ask), amount: wholeUnits(fee) } : undefined,
			}
		}
	}
	return {}
}

// A pair's two assets don't change: ask once per pair for the session (a failure is asked again).
const pairs = new Map<string, Promise<string[]>>()
function pairAssets(contract: string): Promise<string[]> {
	let hit = pairs.get(contract)
	if (!hit) {
		hit = wasmQuery<{ asset_infos?: unknown[] }>(contract, { pair: {} }).then((p) => (p.asset_infos ?? []).map(assetDenom).filter((d): d is string => !!d))
		hit.catch(() => pairs.delete(contract))
		pairs.set(contract, hit)
	}
	return hit
}

/** The other asset of a Terraswap-style pair, when the contract answers { pair: {} }. */
async function pairCounterpart(contract: string, offer: string): Promise<string | undefined> {
	const assets = await pairAssets(contract).catch((): string[] => [])
	return assets.length === 2 && assets.includes(offer) ? assets.find((d) => d !== offer) : undefined
}

type SwapIntent = {
	offer: Coin
	/** The token asked for, when the message names it. */
	target?: string
	/** The least it accepts, in the target's base units. */
	min?: string
	/** Exact-output swaps: the amount wanted (`offer` is then the most it spends). */
	exactOut?: string
	/** A Terraswap-style pair: ask it for its other asset when the message doesn't name one. */
	pair?: boolean
	rows?: (DetailRow | false | undefined)[]
	groups?: Group[]
}

function swap(call: Call, intent: SwapIntent): Known {
	return known('Swap', async ({ events }) => {
		const outcome = swapOutcome(events, call.contract)
		const target = intent.target ?? outcome.got?.denom ?? (intent.pair ? await pairCounterpart(call.contract, intent.offer.denom) : undefined)
		const via = [text(' via '), address(call.contract)]
		let summary: Part[]
		if (intent.exactOut && target) summary = [text('Swap up to '), coin(intent.offer), text(' for '), amount(target, intent.exactOut), ...via]
		else if (intent.min && target) summary = [text('Swap '), coin(intent.offer), text(' for at least '), amount(target, intent.min), ...via]
		else if (target) summary = [text('Swap '), coin(intent.offer), text(' for '), value(await symbolOf(target)), ...via]
		else summary = [text('Swap '), coin(intent.offer), ...via]
		const got = outcome.got ? [outcome.got] : received(events, call.sender)
		return {
			title: 'Swap',
			summary,
			rows: rows(
				got.length > 0 && row('Received', coins(got)),
				outcome.refund && row('Refunded', coin(outcome.refund)),
				outcome.fee && row('Pool fee', coin(outcome.fee)),
				...(intent.rows ?? []),
			),
			groups: intent.groups,
		}
	})
}

/** The arguments a Terraswap-style pair's swap takes (Choice, Dojo, Astroport…). */
const PAIR_SWAP_KEYS = new Set(['offer_asset', 'ask_asset_info', 'belief_price', 'max_spread', 'to', 'deadline'])

/** A Choice route step ({ amm_swap: { pool_address… } }, { orderbook_swap: { market_id… } }…) as a venue. */
function routeStep(step: unknown): Part[] {
	const v = variant(step)
	if (!v) return [value('?')]
	const [kind, f] = v
	if (isStr(f.pool_address)) return [address(f.pool_address)]
	if (isStr(f.market_id)) return [market(f.market_id)]
	const venue = Object.values(f).find((x): x is string => typeof x === 'string' && /^inj1/.test(x))
	return venue ? [value(humanizeKey(kind)), text(' '), address(venue)] : [value(humanizeKey(kind))]
}

/** The token a route step asks for. */
function stepTarget(step: unknown): string | undefined {
	const f = variant(step)?.[1]
	if (!f) return
	return assetDenom(f.ask_asset_info) ?? (isStr(f.target_denom) ? f.target_denom : isStr(f.ask_denom) ? tokenDenom(f.ask_denom) : undefined)
}

/** Choice aggregator stages: each stage splits its input over paths of pools and order books. */
function routeGroups(stages: unknown[]): Group[] {
	return stages.flatMap((stage, i) => {
		const splits = isObject(stage) && Array.isArray(stage.splits) ? stage.splits : []
		const items = splits.filter(isObject).map((split) => {
			const path = Array.isArray(split.path) ? split.path : []
			return {
				title: typeof split.percent === 'number' ? `${split.percent}%` : 'Path',
				summary: path.flatMap((step, j) => [...(j > 0 ? [text(' → ')] : []), ...routeStep(step)]),
			}
		})
		return items.length ? [{ label: stages.length > 1 ? `Route, stage ${i + 1}` : 'Route', items }] : []
	})
}

/** The token the last stage of a Choice route asks for. */
function routeTarget(stages: unknown[]): string | undefined {
	const last = stages.at(-1)
	const split = isObject(last) && Array.isArray(last.splits) ? last.splits.find(isObject) : undefined
	const path = split && Array.isArray(split.path) ? split.path : []
	return stepTarget(path.at(-1))
}

export function swapKnown(call: Call): Known | undefined {
	const a = call.args
	const paid = call.funds.length === 1 ? call.funds[0] : undefined
	const recipient = (key: string) => isStr(a[key]) && a[key] !== call.sender && row('Recipient', address(a[key] as string))
	switch (call.method) {
		// Helix's atomic swap contract and its clones (Mito swap): a market order through one or two Helix spot books.
		case 'swap_min_output':
			if (!paid || !isStr(a.target_denom) || !isAmount(a.min_output_quantity)) return
			return swap(call, { offer: paid, target: a.target_denom, min: wholeUnits(a.min_output_quantity) })
		case 'swap_exact_output':
			if (!paid || !isStr(a.target_denom) || !isAmount(a.target_output_quantity)) return
			return swap(call, { offer: paid, target: a.target_denom, exactOut: wholeUnits(a.target_output_quantity) })
		// A Terraswap-style pair: the offer in the message, or the funds (a CW20 send's hook).
		case 'swap': {
			if (!Object.keys(a).every((k) => PAIR_SWAP_KEYS.has(k))) return
			const offerAsset = isObject(a.offer_asset) ? a.offer_asset : undefined
			const offerDenom = assetDenom(offerAsset?.info)
			const offer = offerDenom && isAmount(offerAsset?.amount) ? { denom: offerDenom, amount: wholeUnits(offerAsset.amount as string) } : paid
			if (!offer) return
			return swap(call, {
				offer,
				target: assetDenom(a.ask_asset_info),
				pair: true,
				rows: [isAmount(a.max_spread) && row('Max spread', pct(a.max_spread)), isAmount(a.belief_price) && row('Expected price', dec(a.belief_price)), recipient('to')],
			})
		}
		// Choice's aggregator: stages of split paths over pools and Helix books.
		case 'execute_route': {
			if (!paid || !Array.isArray(a.stages)) return
			return swap(call, {
				offer: paid,
				target: routeTarget(a.stages),
				min: isAmount(a.minimum_receive) ? wholeUnits(a.minimum_receive) : undefined,
				groups: routeGroups(a.stages),
			})
		}
		// A router (Choice, Astroport…): one path of pair hops.
		case 'execute_swap_operations': {
			if (!paid || !Array.isArray(a.operations)) return
			return swap(call, {
				offer: paid,
				target: stepTarget(a.operations.at(-1)),
				min: isAmount(a.minimum_receive) ? wholeUnits(a.minimum_receive) : undefined,
				rows: [row('Hops', value(String(a.operations.length))), recipient('to')],
			})
		}
		// A Choice CLMM pool: the direction follows the funds; the minimum has no denom in the message.
		case 'swap_exact_input':
			if (!paid || !('minimum_amount_out' in a)) return
			return swap(call, { offer: paid, rows: [recipient('recipient')] })
	}
}

// --- TrueCurrent RFQ ---------------------------------------------------------------------------------------------------------

/** Exact sum of decimal strings (quantities): scaled to 18 places as integers. */
function sumDec(list: string[]): string {
	const SCALE = 18
	const total = list.reduce((acc, s) => {
		const [int = '0', frac = ''] = s.split('.')
		return acc + BigInt(int + frac.padEnd(SCALE, '0').slice(0, SCALE))
	}, 0n)
	return shiftDec(total.toString(), -SCALE)
}

/** The quantity the makers filled, from the contract's rfq-accept-quote event ({ results: [{ maker, q, m }] }). */
function rfqFilled(events: ExplorerEvent[], contract: string): string | undefined {
	const e = wasmEvents(events, contract).find((x) => x.type === 'wasm-rfq-accept-quote')
	const results = e ? parseJson(attr(e, 'results')) : undefined
	if (!Array.isArray(results)) return
	return sumDec(results.flatMap((r) => (isObject(r) && isAmount(r.q) ? [r.q] : [])))
}

/**
 * accept_quote: the taker trades `quantity` against signed maker quotes (docs/research/truecurrent.md). A margin of "0"
 * reduces or closes a position instead of opening one; worst_price is the most a long pays, the least a short accepts.
 */
export function rfqKnown(call: Call): Known | undefined {
	const a = call.args
	if (call.method !== 'accept_quote' || !isStr(a.market_id) || !isStr(a.direction) || !isAmount(a.quantity)) return
	const long = a.direction.toLowerCase() === 'long'
	const reduce = a.margin === '0'
	const action = reduce ? (long ? 'Reduce short' : 'Reduce long') : long ? 'Long' : 'Short'
	const { market_id: marketId, quantity, worst_price: worst, margin } = a
	return known(action, async ({ events }) => {
		const info = await marketInfo(marketId).catch(() => undefined)
		const base = baseSymbol(info?.ticker ?? '')
		const filled = rfqFilled(events, call.contract)
		const quotes = Array.isArray(a.quotes) ? a.quotes.length : 0
		const size = (q: string) => (base ? value(fmtDec(q), { unit: base, title: q }) : dec(q))
		const inQuote = (x: string) => (info ? price(humanAmount(info.quoteDenom, x)) : dec(x))
		return {
			title: 'Trade via RFQ',
			summary: [
				text(reduce ? `${action} by ` : `${action} `),
				size(quantity),
				...(isAmount(worst) ? [text(long ? ' at up to ' : ' at no less than '), inQuote(worst)] : []),
				text(' on '),
				market(marketId),
				text(' via '),
				address(call.contract),
			],
			rows: rows(
				filled !== undefined && row('Filled', size(filled)),
				isAmount(margin) && !reduce && row('Margin', inQuote(margin)),
				quotes > 0 && row('Quotes', value(String(quotes))),
				(typeof a.rfq_id === 'number' || isStr(a.rfq_id)) && row('RFQ id', id(String(a.rfq_id))),
				isStr(a.cid) && row('Client id', id(a.cid)),
			),
		}
	})
}

// --- Lending -------------------------------------------------------------------------------------------------------------

/** Lending markets whose generic verbs (deposit, withdraw, redeem) mean lending. */
const LENDING_MARKETS = new Set([HYDRO_LOAN, NEPTUNE_MARKET])

/** How each lending message reads: its label, its verb and the word before the market. */
const LENDING: Record<string, { label: string; verb: string; prep: string; marketsOnly?: true }> = {
	lend: { label: 'Lend', verb: 'Lend', prep: 'to' },
	borrow: { label: 'Borrow', verb: 'Borrow', prep: 'from' },
	repay: { label: 'Repay', verb: 'Repay', prep: 'to' },
	deposit: { label: 'Supply', verb: 'Supply', prep: 'to', marketsOnly: true },
	withdraw: { label: 'Withdraw', verb: 'Withdraw', prep: 'from', marketsOnly: true },
	redeem: { label: 'Redeem', verb: 'Redeem', prep: 'at', marketsOnly: true },
	deposit_collateral: { label: 'Add collateral', verb: 'Deposit', prep: 'as collateral to', marketsOnly: true },
	withdraw_collateral: { label: 'Remove collateral', verb: 'Withdraw', prep: 'of collateral from', marketsOnly: true },
}

/**
 * Hydro Lending and Neptune: the asset comes in as funds (or a CW20 send), or is named by the message (denom,
 * asset_info, asset) with an amount. A withdraw without an amount takes everything (Hydro's Max).
 */
export function lendingKnown(call: Call): Known | undefined {
	const spec = LENDING[call.method]
	if (!spec || (spec.marketsOnly && !LENDING_MARKETS.has(call.contract))) return
	const a = call.args
	const named = assetDenom(a.denom ?? a.asset_info ?? a.asset)
	const paid: Coin | undefined = call.funds.length === 1 ? call.funds[0] : named && isAmount(a.amount) ? { denom: named, amount: wholeUnits(a.amount) } : undefined
	if (!paid && !(call.method === 'withdraw' && named)) return
	return known(spec.label, async ({ events }) => ({
		title: spec.label,
		summary: [
			text(`${spec.verb} `),
			...(paid ? [coin(paid)] : [text('all '), value(await symbolOf(named!))]),
			text(` ${spec.prep} `),
			address(call.contract),
		],
		rows: rows(
			receivedRow(call, events),
			(typeof a.account_index === 'number' || isStr(a.account_index)) && row('Account', value(`#${a.account_index}`)),
		),
	}))
}

// --- Hydro liquid staking ---------------------------------------------------------------------------------------------------

/** hINJ rewards come in INJ (native) or HDRO (token) (docs/research/hydro.md §1). */
const REWARD_TOKEN: Record<string, string> = { native: 'INJ', token: 'HDRO' }

/** Hydro's hINJ and yINJ messages (features/liquid/hydro-msgs.ts). */
export function hydroKnown(call: Call): Known | undefined {
	const a = call.args
	const paid = call.funds.length === 1 ? call.funds[0] : undefined
	const at = [text(' via '), address(call.contract)]
	const withReceived = (label: string, title: string, summary: Part[], extra: (DetailRow | false)[] = []) =>
		known(label, ({ events }) => ({ title, summary, rows: rows(receivedRow(call, events), ...extra) }))
	const { lsdMain, lsdProxy, rewardStaking, yinj } = HYDRO
	switch (`${call.contract} ${call.method}`) {
		case `${lsdProxy} delegate`:
			if (!paid) return
			return withReceived('Stake', 'Liquid stake', [text('Stake '), coin(paid), text(' for hINJ'), ...at])
		case `${yinj} stake`:
			if (!paid) return
			return withReceived('Stake', 'Liquid stake', [text('Stake '), coin(paid), text(' for yINJ'), ...at])
		case `${lsdMain} undelegate`:
			if (!isAmount(a.amount)) return
			return withReceived('Unstake', 'Unstake', [text('Unstake '), amount(`cw20:${HYDRO.hinj}`, wholeUnits(a.amount)), ...at])
		case `${yinj} unstake`:
			if (!paid) return
			return withReceived('Unstake', 'Unstake', [text('Unstake '), coin(paid), ...at])
		case `${lsdMain} withdraw`:
		case `${yinj} withdraw`:
			return withReceived('Withdraw', 'Withdraw unstaked', [text('Withdraw unstaked INJ from '), address(call.contract)], [
				(typeof a.batch_id === 'number' || isStr(a.batch_id)) && row('Batch', value(`#${a.batch_id}`)),
			])
		case `${rewardStaking} claim`:
			return withReceived('Claim rewards', 'Claim rewards', [text('Claim hINJ staking rewards from '), address(call.contract)])
		case `${rewardStaking} update_user_reward_type`: {
			const token = REWARD_TOKEN[String(a.reward_type)]
			if (!token) return
			return known('Set reward type', () => ({ title: 'Set reward type', summary: [text('Take hINJ rewards in '), value(token)] }))
		}
	}
}

// --- Community BuyBack ---------------------------------------------------------------------------------------------------------

/** join_pool commits INJ to the open round with a one-time ticket; claim collects a finished round's share. */
export function buybackKnown(call: Call): Known | undefined {
	if (call.contract !== BUYBACK) return
	const a = call.args
	const paid = call.funds[0]
	if (call.method === 'join_pool' && paid) {
		return known('Join BuyBack', () => ({
			title: 'Join BuyBack',
			summary: [text('Commit '), coin(paid), text(' to '), address(call.contract)],
			rows: rows(isStr(a.tx_id) && row('Ticket', value(a.tx_id, { mono: true }))),
		}))
	}
	if (call.method === 'claim' && (typeof a.round_id === 'number' || isStr(a.round_id))) {
		return known('Claim BuyBack', ({ events }) => ({
			title: 'Claim BuyBack',
			summary: [text('Claim round '), value(`#${a.round_id}`), text(' of '), address(call.contract)],
			rows: rows(receivedRow(call, events)),
		}))
	}
}

// --- Spot grid bots ----------------------------------------------------------------------------------------------------------

/** The market a grid contract's event names (its contracts each trade one spot market). */
function gridMarket(events: ExplorerEvent[], contract: string, type: string): string | undefined {
	const e = wasmEvents(events, contract).find((x) => x.type === type)
	return (e && attr(e, 'market_id')) || undefined
}

/** The grid's price bounds, in the market's prices when it is known (chain prices are per base unit). */
async function priceRange(bounds: unknown[], marketId: string | undefined): Promise<Part[]> {
	const [lo, hi] = bounds
	if (!isAmount(lo) || !isAmount(hi)) return []
	const info = marketId ? await marketInfo(marketId).catch(() => undefined) : undefined
	const shift = info?.kind === 'spot' ? info.baseDecimals - info.quoteDecimals : 0
	return [dec(shiftDec(lo, shift)), text(' – '), dec(shiftDec(hi, shift))]
}

/**
 * The grid bots' messages (their events name the contract "grid"): a user creates or closes a strategy on its own
 * subaccount; a keeper runs the strategies' orders and releases closed ones' deposits.
 */
export function gridKnown(call: Call): Known | undefined {
	const a = call.args
	const on = [text(' on '), address(call.contract)]
	switch (call.method) {
		case 'create_strategy': {
			if (!isStr(a.subaccount_id) || !Array.isArray(a.bounds)) return
			const { subaccount_id: sub, bounds } = a
			const strategy = variant(a.strategy_type)
			return known('Create grid strategy', async ({ events }) => {
				const id = gridMarket(events, call.contract, 'wasm-create_strategy')
				const trailing = strategy && isAmount(strategy[1].lower_trailing_bound) && isAmount(strategy[1].upper_trailing_bound)
				return {
					title: 'Create grid strategy',
					summary: [text('Create a grid strategy'), ...(id ? [text(' on '), market(id)] : on), ...(call.funds.length ? [text(' with '), ...coins(call.funds)] : [])],
					rows: rows(
						row('Price range', await priceRange(bounds, id)),
						(typeof a.levels === 'number' || isStr(a.levels)) && row('Levels', value(String(a.levels))),
						strategy && row('Strategy', value(humanizeKey(strategy[0]), { title: strategy[0] })),
						trailing && row('Trailing range', await priceRange([strategy[1].lower_trailing_bound, strategy[1].upper_trailing_bound], id)),
						a.stop_loss != null && row('Stop loss', value(JSON.stringify(a.stop_loss), { mono: true })),
						a.take_profit != null && row('Take profit', value(JSON.stringify(a.take_profit), { mono: true })),
						isAmount(a.slippage) && row('Slippage', dec(a.slippage)),
						isStr(a.exit_type) && row('Exit', value(humanizeKey(a.exit_type))),
						!!id && row('Contract', address(call.contract)),
						row('Subaccount', subaccount(sub)),
					),
				}
			})
		}
		case 'close_strategy': {
			if (!isStr(a.subaccount_id)) return
			const sub = a.subaccount_id
			return known('Close grid strategy', ({ events }) => {
				const id = gridMarket(events, call.contract, 'wasm-close_strategy_request')
				return { title: 'Close grid strategy', summary: [text('Close the grid strategy of '), subaccount(sub), ...on], rows: rows(!!id && row('Market', market(id))) }
			})
		}
		case 'execute_orders_multiple':
		case 'remove_subaccount_deposits': {
			if (!Array.isArray(a.subaccounts)) return
			const subs: unknown[] = a.subaccounts
			const n = subs.length
			const strategies = `${n} grid ${n === 1 ? 'strategy' : 'strategies'}`
			if (call.method === 'remove_subaccount_deposits') {
				return known('Remove grid deposits', () => ({
					title: 'Remove grid deposits',
					summary: [text(`Remove the deposits of ${strategies}`), ...on],
					rows: rows(n === 1 && isStr(subs[0]) && row('Subaccount', subaccount(subs[0] as string))),
				}))
			}
			return known('Execute grid orders', ({ events }) => {
				const own = wasmEvents(events, call.contract)
				const created = count(own, 'wasm-create_orders_for')
				const failed = own.filter((e) => e.type === 'wasm-execute_failed')
				const idle = count(own, 'wasm-no_orders_created_for')
				const parts = [created && `orders placed for ${created}`, failed.length && `${failed.length} failed`, idle && `${idle} unchanged`].filter(Boolean).join(', ')
				const result = parts.charAt(0).toUpperCase() + parts.slice(1)
				return {
					title: 'Execute grid orders',
					summary: [text(`Execute orders for ${strategies}`), ...on],
					rows: rows(!!result && row('Result', value(result)), failed.length > 0 && row('Error', value(attr(failed[0], 'error_message')))),
				}
			})
		}
	}
}
