// Venue: Helix's atomic swap contract, a market order through up to two Helix spot order books in one tx. Works with
// every wallet. Bank denoms only. Quote: { get_output_quantity } (base units, decimal string). Execute:
// { swap_min_output: { target_denom, min_output_quantity } } with the input as funds (sdk-ts ExecArgSwapMinOutput's shape).
import { lcd, wasmQuery } from '$lib/injective/rpc'
import { broadcast } from '$lib/injective/tx'
import { toBase } from '$lib/format'
import { normalizeDenom } from './forms'
import type { Quote, SwapRequest } from './types'

export const HELIX_SWAP = 'inj1psk3468yr9teahgz73amwvpfjehnhczvkrhhqx'

type OutputQuantity = { result_quantity: string }
type Route = { steps: string[] }
type SpotMarket = { market: { base_denom: string; quote_denom: string; min_notional: string; quote_decimals: number } }
type Market = { base: string; quote: string; minNotional: bigint }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const whole = (quantity: string) => BigInt(quantity.split('.')[0] || '0')

// Market minimums rarely change: keep them for the session (a failed read is retried next time).
const markets = new Map<string, Promise<Market>>()
function market(id: string): Promise<Market> {
	let hit = markets.get(id)
	if (!hit) {
		hit = lcd<SpotMarket>(`/injective/exchange/v2/spot/markets/${id}`).then(({ market: m }) => ({
			base: m.base_denom,
			quote: m.quote_denom,
			// v2 states it in human quote units; compare in base units.
			minNotional: toBase(m.min_notional, m.quote_decimals) ?? 0n,
		}))
		hit.catch(() => markets.delete(id))
		markets.set(id, hit)
	}
	return hit
}

/**
 * Whether every order of the swap reaches its market's minimum notional. The chain rejects the whole swap otherwise
 * ("order notional … is less than the minimum notional"), although get_output_quantity still quotes it. A route has one
 * or two markets (get_route may list them in the stored direction, so order is not relied on); an order's notional is
 * the amount on its market's quote side: the input, the output, or the amount between the two markets.
 */
async function meetsMinimums(source: string, target: string, amountIn: bigint, amountOut: bigint): Promise<boolean> {
	const route = await wasmQuery<Route>(HELIX_SWAP, { get_route: { source_denom: source, target_denom: target } })
	const legs = await Promise.all(route.steps.map(market))
	const middle = legs.length === 2 ? [legs[0].base, legs[0].quote].find((d) => same(d, legs[1].base) || same(d, legs[1].quote)) : undefined
	let middleAmount: bigint | undefined
	for (const leg of legs) {
		let notional: bigint
		if (same(leg.quote, source)) notional = amountIn
		else if (same(leg.quote, target)) notional = amountOut
		else if (middle && same(leg.quote, middle)) notional = middleAmount ??= await amountBetween(source, middle, target, amountIn, amountOut)
		else return false // a market that does not fit the pair: don't offer what can't be checked
		// 1% margin: buys spend slightly less than the input (fees, quantity ticks), so stay clear of the edge.
		if ((notional * 99n) / 100n < leg.minNotional) return false
	}
	return true
}

/** The amount of the middle denom between the two markets of a two-step route. */
async function amountBetween(source: string, middle: string, target: string, amountIn: bigint, amountOut: bigint): Promise<bigint> {
	try {
		const a = await wasmQuery<OutputQuantity>(HELIX_SWAP, { get_output_quantity: { from_quantity: amountIn.toString(), source_denom: source, target_denom: middle } })
		return whole(a.result_quantity)
	} catch {
		// No stored route for source → middle: ask what the second market needs to pay out amountOut.
		const a = await wasmQuery<OutputQuantity>(HELIX_SWAP, { get_input_quantity: { to_quantity: amountOut.toString(), source_denom: middle, target_denom: target } })
		return whole(a.result_quantity)
	}
}

/** A quote from Helix, or null when it has no route for the pair (the contract only knows configured routes). */
export async function quoteHelix(req: SwapRequest): Promise<Quote | null> {
	const { from, to, amountIn, slippageBps, account } = req
	if (from.denom.startsWith('cw20:') || to.denom.startsWith('cw20:')) return null
	const source = normalizeDenom(from.denom)
	const target = normalizeDenom(to.denom)
	let answer: OutputQuantity
	try {
		answer = await wasmQuery<OutputQuantity>(HELIX_SWAP, { get_output_quantity: { from_quantity: amountIn.toString(), source_denom: source, target_denom: target } })
	} catch (err) {
		// No route for the pair is a query error; a busy node (429) is a failure to report, not "no route".
		if (/route|not found|unknown|no .*market/i.test(String((err as Error).message))) return null
		throw err
	}
	// Base units with a fraction: what arrives is the whole part.
	const amountOut = whole(answer.result_quantity)
	if (amountOut <= 0n) return null
	if (!(await meetsMinimums(source, target, amountIn, amountOut))) return null
	const minOut = (amountOut * BigInt(10_000 - slippageBps)) / 10_000n
	return {
		venue: 'helix',
		name: 'Helix order book',
		request: req,
		amountIn,
		amountOut,
		minOut,
		slippage: true,
		needsEvm: false,
		signable: !!account,
		at: Date.now(),
		execute: async () => {
			if (!account) throw new Error('Connect a wallet first.')
			const { executeMsg } = await import('./wasm-msgs')
			const msg = { swap_min_output: { target_denom: target, min_output_quantity: minOut.toString() } }
			return broadcast(executeMsg(account.injective, HELIX_SWAP, msg, { denom: source, amount: amountIn.toString() }))
		},
	}
}
