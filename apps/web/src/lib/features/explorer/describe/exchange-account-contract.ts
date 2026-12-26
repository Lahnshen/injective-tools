// MsgPrivilegedExecuteContract in words: the exchange runs a contract on the sender's behalf, with `funds` (a coin
// string) and `data` (JSON: { name, args, origin }). Two shapes recur on mainnet: the swap router's execute_route (an
// aggregator route through AMM pools and order books; almost every recent one is an arbitrage bot's round trip) and
// Mito vault subscribe/redeem. Anything else reads as a plain contract call.
import type { Coin } from '../api'
import { tokenInfo } from './lookups'
import { address, amount, code, coins, humanizeName, market, obj, rows, str, subaccount, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, Part, Value } from './types'
import { attr, base64Text, enumWords, fundsOf, pct, pretty, received, row } from './exchange-account-util'

/** One hop of a route: through an AMM pool or an order book, from one denom to another. */
type Hop = { kind: 'amm' | 'orderbook'; venue: string; from: string; to: string }
type Route = { minimumReceive: string; hops: Hop[]; finalDenom: string }
type Call = { name: string; args?: Value; msg?: Value; origin: string; data: unknown }

const parseJson = (s: string): unknown => {
	try {
		return JSON.parse(s)
	} catch {
		return undefined
	}
}
const asObj = (x: unknown): Value | undefined => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Value) : undefined)

/** The call in `data`: its name, args, and the contract message (args.msg, an object or base64 JSON). */
function parseCall(v: Value): Call {
	const raw = str(v, 'data')
	const data = parseJson(raw) ?? raw
	const d = asObj(data)
	const args = obj(d, 'args')
	const m = args?.msg
	const msg = asObj(m) ?? (typeof m === 'string' ? asObj(parseJson(base64Text(m) ?? m)) : undefined)
	return { name: str(d, 'name'), args, msg, origin: str(d, 'origin'), data }
}

/** An asset info ({ native_token: { denom } } or { token: { contract_addr } }) as a denom. */
const assetDenom = (info: Value | undefined): string => str(obj(info, 'native_token'), 'denom') || str(obj(info, 'token'), 'contract_addr')

/** The router's execute_route as hops in order (splits of a stage one after another), from the offered denom. */
function parseRoute(msg: Value | undefined, offerDenom: string): Route | undefined {
	const route = obj(msg, 'execute_route')
	if (!route) return
	const hops: Hop[] = []
	let finalDenom = offerDenom
	const stages = Array.isArray(route.stages) ? route.stages : []
	for (const stage of stages) {
		const splits = Array.isArray(asObj(stage)?.splits) ? (asObj(stage)!.splits as unknown[]) : []
		let stageOut = finalDenom
		for (const split of splits) {
			let denom = finalDenom
			const path = Array.isArray(asObj(split)?.path) ? (asObj(split)!.path as unknown[]) : []
			for (const op of path) {
				const amm = obj(asObj(op), 'amm_swap')
				const book = obj(asObj(op), 'orderbook_swap')
				if (amm) {
					const to = assetDenom(obj(amm, 'ask_asset_info'))
					hops.push({ kind: 'amm', venue: str(amm, 'pool_address'), from: assetDenom(obj(amm, 'offer_asset_info')) || denom, to })
					denom = to
				} else if (book) {
					const to = str(book, 'target_denom')
					hops.push({ kind: 'orderbook', venue: str(book, 'market_id'), from: denom, to })
					denom = to
				}
			}
			stageOut = denom
		}
		finalDenom = stageOut
	}
	return { minimumReceive: str(route, 'minimum_receive'), hops, finalDenom }
}

/** The vault a Mito LP denom belongs to ('factory/<master>/lp<vault>'). */
const vaultOfLp = (denom: string) => /\/lp(inj1[0-9a-z]{38,58})$/.exec(denom)?.[1] ?? ''

type Shape = { kind: 'route'; route: Route; offer?: Coin } | { kind: 'subscribe' } | { kind: 'redeem' } | { kind: 'call' }

function shapeOf(v: Value, call: Call): Shape {
	const offer = fundsOf(v.funds)[0]
	const route = parseRoute(call.msg, offer?.denom ?? '')
	if (route && route.hops.length) return { kind: 'route', route, offer }
	if (call.name === 'VaultSubscribe' || obj(call.msg, 'subscribe')) return { kind: 'subscribe' }
	if (call.name === 'VaultRedeem' || obj(call.msg, 'redeem')) return { kind: 'redeem' }
	return { kind: 'call' }
}

/** A route that ends in the token it started with: an arbitrage loop. */
const isLoop = (s: Shape) => s.kind === 'route' && !!s.offer && s.route.finalDenom === s.offer.denom

export function privilegedLabel(v: Value): string {
	const s = shapeOf(v, parseCall(v))
	if (s.kind === 'route') return isLoop(s) ? 'Arbitrage' : 'Swap'
	if (s.kind === 'subscribe') return 'Subscribe to vault'
	if (s.kind === 'redeem') return 'Redeem from vault'
	return 'Execute contract'
}

/** The aggregator's own report of a finished route: the amount out and each leg's amounts. */
type Leg = { offerDenom: string; offerAmount: string; askDenom: string; askAmount: string }
function routeResult(ctx: DescribeContext): { final?: Coin; legs: Leg[] } {
	const ev = ctx.events.find((e) => e.type === 'wasm-aggregator_swap')
	if (!ev) return { legs: [] }
	const denom = attr(ev, 'swap_final_denom')
	const amt = attr(ev, 'swap_final_amount')
	const results = parseJson(attr(ev, 'swap_results') ?? '')
	const legs = (Array.isArray(results) ? results : []).map(asObj).map((r) => ({
		offerDenom: str(r, 'offer_denom'),
		offerAmount: str(r, 'offer_amount'),
		askDenom: str(r, 'ask_denom'),
		askAmount: str(r, 'ask_amount'),
	}))
	return { final: denom && amt ? { denom, amount: amt } : undefined, legs }
}

async function describeRoute(v: Value, ctx: DescribeContext, call: Call, route: Route, offer: Coin | undefined): Promise<Description> {
	const contract = str(v, 'contract_address')
	const sender = str(v, 'sender')
	const ok = ctx.tx.code === 0
	const result = ok ? routeResult(ctx) : { legs: [] as Leg[] }
	const got = ok ? received(ctx.events, sender) : []
	const final = result.final ?? got.find((c) => c.denom === route.finalDenom)
	const loop = !!offer && route.finalDenom === offer.denom

	// Each hop: the amounts the aggregator reports when the route ran, the token symbols otherwise.
	const legsMatch = result.legs.length === route.hops.length
	const symbols = legsMatch ? [] : await Promise.all([...new Set(route.hops.flatMap((h) => [h.from, h.to]))].map(async (d) => [d, (await tokenInfo(d).catch(() => undefined))?.symbol || d] as const))
	const sym = new Map(symbols)
	const hopRows: DetailRow[] = route.hops.map((h, i) => {
		const leg = legsMatch ? result.legs[i] : undefined
		const move: Part[] = leg
			? [amount(leg.offerDenom, leg.offerAmount), text(' → '), amount(leg.askDenom, leg.askAmount)]
			: [value(`${sym.get(h.from) ?? h.from} → ${sym.get(h.to) ?? h.to}`)]
		const venue: Part[] = h.kind === 'amm' ? [text(' on pool '), address(h.venue)] : [text(' on '), market(h.venue)]
		return row(`Hop ${i + 1}`, move, h.venue && venue)
	})

	const profit = loop && offer && final ? BigInt(final.amount.split('.')[0]) - BigInt(offer.amount.split('.')[0]) : undefined
	const leftovers = got.filter((c) => c.denom !== final?.denom)
	const out: Part[] = final ? [amount(final.denom, final.amount)] : route.minimumReceive ? [text('at least '), amount(route.finalDenom, route.minimumReceive)] : [value('tokens')]

	return {
		title: loop ? 'Arbitrage' : 'Swap',
		summary: [text('Swap '), ...(offer ? [amount(offer.denom, offer.amount)] : [value('tokens')]), text(' for '), ...out, ...(contract ? [text(' via '), address(contract)] : [])],
		rows: rows(
			row('Profit', profit !== undefined && route.finalDenom && amount(route.finalDenom, profit)),
			row('Minimum received', final && route.minimumReceive && amount(route.finalDenom, route.minimumReceive)),
			...hopRows,
			row('Also received', leftovers.length > 0 && coins(leftovers)),
			row('Aggregator', str(call.args, 'contract') && address(str(call.args, 'contract'))),
		),
	}
}

function describeVault(v: Value, ctx: DescribeContext, call: Call, subscribe: boolean): Description {
	const sender = str(v, 'sender')
	const funds = fundsOf(v.funds)
	const ok = ctx.tx.code === 0
	// The vault is the contract that reports the LP change; for a redeem, the LP denom also names it.
	const lpEvent = ok ? ctx.events.find((e) => e.type === 'wasm-lp_balance_changed') : undefined
	const vault = attr(lpEvent, '_contract_address') || funds.map((c) => vaultOfLp(c.denom)).find(Boolean) || ''
	const got = ok ? received(ctx.events, sender) : []
	const slippage = str(obj(obj(call.msg, 'subscribe'), 'slippage'), 'max_penalty')
	const redemption = str(obj(call.msg, 'redeem'), 'redemption_type')
	const traderSub = str(call.args, 'trader_subaccount_id')
	const where: Part[] = vault ? [address(vault)] : str(v, 'contract_address') ? [address(str(v, 'contract_address'))] : [value('a vault')]
	return {
		title: subscribe ? 'Subscribe to vault' : 'Redeem from vault',
		summary: subscribe
			? [text('Subscribe '), ...(funds.length ? coins(funds) : [value('tokens')]), text(' to vault '), ...where]
			: [text('Redeem '), ...(funds.length ? coins(funds) : [value('LP tokens')]), text(' from vault '), ...where],
		rows: rows(
			row('Received', got.length > 0 && coins(got)),
			row('Max slippage', slippage && pct(slippage)),
			row('Redemption', redemption && value(enumWords(redemption))),
			row('Subaccount', traderSub && subaccount(traderSub)),
			row('Via', vault && str(v, 'contract_address') && address(str(v, 'contract_address'))),
		),
	}
}

function describeCall(v: Value, ctx: DescribeContext, call: Call): Description {
	const sender = str(v, 'sender')
	const contract = str(v, 'contract_address')
	const funds = fundsOf(v.funds)
	const got = ctx.tx.code === 0 ? received(ctx.events, sender) : []
	// Show the contract message decoded (args.msg is often base64 JSON) rather than the escaped data string.
	const data = asObj(call.data)
	const shown = data && call.msg ? { ...data, args: { ...call.args, msg: call.msg } } : call.data
	return {
		title: 'Execute contract',
		summary: [text('Call '), contract ? address(contract) : value('a contract'), ...(funds.length ? [text(' with '), ...coins(funds)] : [])],
		rows: rows(
			row('Function', call.name && value(humanizeName(call.name))),
			row('Received', got.length > 0 && coins(got)),
			row('Origin', call.origin && call.origin !== sender && address(call.origin)),
			row('Data', shown !== undefined && shown !== '' && code(typeof shown === 'string' ? shown : pretty(shown))),
		),
	}
}

export async function describePrivileged(v: Value, ctx: DescribeContext): Promise<Description> {
	const call = parseCall(v)
	const s = shapeOf(v, call)
	if (s.kind === 'route') return describeRoute(v, ctx, call, s.route, s.offer)
	if (s.kind === 'subscribe' || s.kind === 'redeem') return describeVault(v, ctx, call, s.kind === 'subscribe')
	return describeCall(v, ctx, call)
}
