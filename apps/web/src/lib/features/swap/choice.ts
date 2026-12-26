// Venue: Choice's aggregator (docs/research/choice.md §5 "v2 UI"), asked through the app's API (/api/choice/route).
// One answer per request: the better of an EVM route (Choice's EVM aggregator / UniversalRouter) and a CosmWasm route
// (the CosmWasm aggregator), net of gas. Every answer is vetted (choice-vet.ts) before it is shown or signed.
import { ApiError, apiGet } from '$lib/api'
import { broadcast, sendEvmTx } from '$lib/injective/tx'
import type { Hex } from '$lib/wallet/wallet.svelte'
import { vetEvm, vetPriceOnly, vetWasm, type ChoiceLeg, type ChoiceRoute, type Expect } from './choice-vet'
import { permit2Approvals, sendInOrder } from './evm'
import { NATIVE, routeForm, sameForm, wasmForm } from './forms'
import type { Quote, RoutePath, SwapRequest } from './types'

type Health = { status: string; features: Record<string, boolean> }
let health: { at: number; value: Promise<Health> } | undefined

/**
 * Whether Choice's route feature is on (/api/choice/health, asked at most every 30 s). Throws when Choice can't be
 * reached, so the venue is reported as unreachable rather than as having no route (a failure is asked again next time).
 */
async function routeLive(): Promise<boolean> {
	if (!health || Date.now() - health.at > 30_000) {
		const value = apiGet<Health>('/choice/health')
		health = { at: Date.now(), value }
		value.catch(() => {
			if (health?.value === value) health = undefined
		})
	}
	return (await health.value).features.route === true
}

/** The route (null when Choice has none for this pair and size). */
async function ask(query: Record<string, string>): Promise<ChoiceRoute | null> {
	try {
		return await apiGet<ChoiceRoute>(`/choice/route?${new URLSearchParams(query)}`)
	} catch (err) {
		// The app's API answers 404 for Choice's "no route" / "no pool connects these two tokens" / "could not price".
		if (err instanceof ApiError && err.status === 404) return null
		throw err
	}
}

// Choice answers vms=wasm alone with "no route" for every pair today (choice.md, "Learned while building /swap"). A pair
// that got that answer isn't asked wasm-only again for 5 minutes, so a Keplr/Leap tab makes one request per refresh
// instead of two; after that the CosmWasm-only ask is tried again.
const WASM_ONLY_RETRY_MS = 5 * 60_000
const noWasmOnly = new Map<string, number>()

/**
 * Choice's CosmWasm-only answer for a pair, unless it recently had none. Any failure of this ask (Choice also answers it
 * with "the router's state is not current" at times) counts as none: the caller then asks with both VMs.
 */
async function askWasmOnly(query: Record<string, string>): Promise<ChoiceRoute | null> {
	const pair = `${query.tokenIn}|${query.tokenOut}`.toLowerCase()
	if (Date.now() - (noWasmOnly.get(pair) ?? 0) < WASM_ONLY_RETRY_MS) return null
	const r = await ask({ ...query, vms: 'wasm' }).catch(() => null)
	if (r) noWasmOnly.delete(pair)
	else noWasmOnly.set(pair, Date.now())
	return r
}

/** A quote from Choice, or null when it has no route (or its route feature is off). Throws Refused for a bad answer. */
export async function quoteChoice(req: SwapRequest): Promise<Quote | null> {
	if (!(await routeLive())) return null
	const { from, to, amountIn, slippageBps, account } = req
	const [tokenIn, tokenOut] = await Promise.all([routeForm(from), routeForm(to)])
	const e: Expect = { tokenIn, tokenOut, wasmIn: wasmForm(from), wasmOut: wasmForm(to), amountIn, slippageBps, recipient: account?.evm }

	const query: Record<string, string> = { tokenIn, tokenOut, amountIn: amountIn.toString(), slippageBps: String(slippageBps) }
	if (account) Object.assign(query, { recipient: account.evm, sender: account.injective })
	// Choice's app asks for a CW20 output with convert=both (it may be paid as the adapter denom, then redeemed) and
	// anything else with convert=true (an adapter denom may be paid as its CW20, then converted).
	query.convert = /^inj1/.test(e.wasmOut) ? 'both' : 'true'
	let r: ChoiceRoute | null
	if (account && !account.canEvm) {
		// Keplr/Leap sign CosmWasm only. Choice answers vms=wasm with "no route" for every pair today, so the pair is
		// asked again with both VMs: a CosmWasm answer is signable, an EVM one is shown as needing an EVM wallet.
		r = (await askWasmOnly(query)) ?? (await ask({ ...query, vms: 'evm,wasm' }))
	} else {
		r = await ask({ ...query, vms: 'evm,wasm' })
	}
	if (!r) return null

	const wasm = r.vm === 'wasm'
	const base = {
		venue: 'choice' as const,
		name: 'Choice',
		request: req,
		amountIn,
		slippage: true,
		needsEvm: !wasm,
		paths: paths(r.legs, tokenIn),
		at: Date.now(),
	}

	if (wasm) {
		const v = vetWasm(r, e)
		return {
			...base,
			amountOut: v.amountOut,
			minOut: v.minOut,
			signable: !!account,
			execute: async () => {
				if (!account) throw new Error('Connect a wallet first.')
				const { executeMsgs } = await import('./wasm-msgs')
				return broadcast(executeMsgs(account.injective, v.messages))
			},
		}
	}

	if (!account) {
		const v = vetPriceOnly(r, e)
		return { ...base, amountOut: v.amountOut, minOut: v.minOut, signable: false, execute: () => Promise.reject(new Error('Connect a wallet first.')) }
	}
	const v = vetEvm(r, e)
	const pulled = tokenIn === NATIVE ? undefined : (tokenIn as Hex)
	const spender = v.spender
	return {
		...base,
		amountOut: v.amountOut,
		minOut: v.minOut,
		signable: account.canEvm,
		// The aggregator's fee (vetted: Choice's treasury, at most 1%) is taken from the output.
		fee: v.fee ? { amount: v.fee.amount, denom: to.denom } : undefined,
		// An ERC-20 input is pulled through Permit2 by the executor: both allowances, for exactly this amount. Read
		// again when sent, so a step that already went through (the user rejected the second one, say) isn't repeated
		// and Permit2's expiry counts from then.
		approval:
			pulled && spender
				? async () => {
						const calls = await permit2Approvals(pulled, account.evm, spender, amountIn)
						if (!calls.length) return null
						return {
							symbol: from.symbol,
							count: calls.length,
							run: async (onStep) => {
								const now = await permit2Approvals(pulled, account.evm, spender, amountIn)
								if (!now.length) throw new Error(`${from.symbol} is already approved. Swap now.`)
								return sendInOrder(now, onStep)
							},
						}
					}
				: undefined,
		execute: () => sendEvmTx(v.tx),
	}
}

/** The legs as paths from the input: a path starts at a leg that spends the input and follows each leg's output. */
function paths(legs: ChoiceLeg[] = [], tokenIn: string): RoutePath[] | undefined {
	const out: RoutePath[] = []
	for (const leg of legs) {
		const hop = { venue: venueLabel(leg.venue), tokenIn: leg.tokenIn, tokenOut: leg.tokenOut }
		const last = out.at(-1)?.hops.at(-1)
		if (last && sameForm(last.tokenOut, leg.tokenIn) && !startsPath(leg, tokenIn)) out.at(-1)!.hops.push(hop)
		else out.push({ shareBps: leg.portionBps, hops: [hop] })
	}
	return out.length ? out : undefined
}

// Choice names native INJ input as the zero address or as wINJ (the EVM aggregator wraps it first).
const startsPath = (leg: ChoiceLeg, tokenIn: string) =>
	sameForm(leg.tokenIn, tokenIn) || (tokenIn === NATIVE && sameForm(leg.tokenIn, '0x0000000088827d2d103ee2d9A6b781773AE03FfB'))

const VENUES: Record<string, string> = { choice: 'Choice', 'launch-curve': 'sprout.fun curve', pumex: 'Pumex', 'INJ orderbook': 'Helix order book' }
const venueLabel = (venue: string) => VENUES[venue] ?? venue
