// Venue: Choice's legacy CosmWasm CLMM pools. Some sprout.fun coins graduated into one of them (sprout's
// graduatedPoolAddress), and a few other pairs have one too. Bank denoms only.
// Source: .research/choice/choice_exchange, packages/choice_clmm_common/src/{pool,factory}.rs, checked against the
// deployed pool code (its wasm names swap_exact_input, minimum_amount_out, recipient, deadline, quote, token_in).
// - Pools are found with the factory's { get_pool: { token_a, token_b, fee } } (either token order) for each of its fee
//   tiers. Each pool is checked on chain before use: instantiated by this factory from the pool code, and its
//   get_config names this factory and exactly the pair. The factory can't create pools any more (its pool_code_id is
//   999999999), so what is found stays valid for the session.
// - Quote: { quote: { token_in: AssetInfo, amount_in } } → { amount_out, amount_in_consumed, fee_amount }.
// - Execute: { swap_exact_input: { minimum_amount_out, recipient: null, deadline: null } } with the input as funds; the
//   pool infers the direction from the funds and pays the sender.
// - Solvency: on 2026-12-18 every one of these pools that still reports liquidity held none of at least one of its two
//   tokens (all nine sprout graduation pools held 0 INJ; INJ/USDT held neither), so its quote promises tokens it can't
//   pay and a simulated swap fails in the bank transfer ("spendable balance 0 … is smaller than …"). A pool is offered
//   only while its bank balances hold both tokens and at least the output: a pool whose books don't match its funds is
//   never traded into.
import { lcd, wasmQuery } from '$lib/injective/rpc'
import { broadcast } from '$lib/injective/tx'
import { normalizeDenom } from './forms'
import type { Quote, SwapRequest } from './types'

const CLMM_FACTORY = 'inj1k58yqvsww97asl6eajx0lja6np03naddfc6cs7'
/** Every pool of the factory runs this code (the pools have no admin: it never changes). */
const CLMM_POOL_CODE_ID = '2039'

type AssetInfo = { native_token?: { denom: string }; token?: { contract_addr: string } }
type PoolConfig = { factory: string; token0: AssetInfo; token1: AssetInfo }
type ContractInfo = { contract_info: { code_id: string; creator: string } }
type FeeTier = { fee: number; tick_spacing: number }
type QuoteAnswer = { amount_out: string; amount_in_consumed: string; fee_amount: string }
type BankBalance = { balance?: { amount: string } }
type Pool = { address: string; fee: number }

const native = (denom: string): AssetInfo => ({ native_token: { denom } })

/** A promise kept for the session; dropped when it fails, so the next call asks again. */
function keep<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
	let hit = cache.get(key)
	if (!hit) {
		hit = load()
		hit.catch(() => cache.delete(key))
		cache.set(key, hit)
	}
	return hit
}

const tiers = new Map<string, Promise<number[]>>()
const feeTiers = () =>
	keep(tiers, CLMM_FACTORY, async () => (await wasmQuery<FeeTier[]>(CLMM_FACTORY, { get_fee_tiers: { limit: 30 } })).map((t) => t.fee))

/** Whether the pool at `address` is the factory's pool for exactly these two denoms. */
async function verify(address: string, a: string, b: string): Promise<boolean> {
	const [info, config] = await Promise.all([
		lcd<ContractInfo>(`/cosmwasm/wasm/v1/contract/${address}`),
		wasmQuery<PoolConfig>(address, { get_config: {} }),
	])
	if (info.contract_info.creator !== CLMM_FACTORY || info.contract_info.code_id !== CLMM_POOL_CODE_ID || config.factory !== CLMM_FACTORY) return false
	const tokens = [config.token0.native_token?.denom, config.token1.native_token?.denom]
	return (tokens[0] === a && tokens[1] === b) || (tokens[0] === b && tokens[1] === a)
}

const pools = new Map<string, Promise<Pool[]>>()
/** The pair's verified pools, one per fee tier that has one. */
function poolsFor(a: string, b: string): Promise<Pool[]> {
	const key = [a, b].sort().join('|')
	return keep(pools, key, async () => {
		const found = await Promise.all(
			(await feeTiers()).map(async (fee) => {
				try {
					const address = await wasmQuery<string>(CLMM_FACTORY, { get_pool: { token_a: native(a), token_b: native(b), fee } })
					return (await verify(address, a, b)) ? { address, fee } : undefined
				} catch (err) {
					// No pool for this tier is a query error; a busy node is a failure to report.
					if (/not found/i.test(String((err as Error).message))) return undefined
					throw err
				}
			}),
		)
		return found.filter((p) => p !== undefined)
	})
}

/** The pool's bank balance of `denom`. */
async function holding(address: string, denom: string): Promise<bigint> {
	const { balance } = await lcd<BankBalance>(`/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=${encodeURIComponent(denom)}`)
	return BigInt(balance?.amount ?? '0')
}

/** The best quote among the pair's legacy Choice pools, or null when none takes the whole amount and can pay for it. */
export async function quoteClmm(req: SwapRequest): Promise<Quote | null> {
	const { from, to, amountIn, slippageBps, account } = req
	if (from.denom.startsWith('cw20:') || to.denom.startsWith('cw20:')) return null
	const source = normalizeDenom(from.denom)
	const target = normalizeDenom(to.denom)
	const found = await poolsFor(source, target)
	if (!found.length) return null

	const answers = await Promise.all(
		found.map(async (pool) => {
			const [answer, held] = await Promise.all([
				wasmQuery<QuoteAnswer>(pool.address, { quote: { token_in: native(source), amount_in: amountIn.toString() } }),
				Promise.all([source, target].map((denom) => holding(pool.address, denom))),
			])
			return { pool, answer, heldIn: held[0]!, heldOut: held[1]! }
		}),
	)
	const usable = answers.filter(
		({ answer, heldIn, heldOut }) =>
			// A pool without the liquidity for all of it consumes less than it is given: the swap would not do what is shown.
			BigInt(answer.amount_in_consumed) >= amountIn &&
			BigInt(answer.amount_out) > 0n &&
			// Its funds must back its books (see the header): both tokens held, and enough of the output to pay.
			heldIn > 0n &&
			heldOut >= BigInt(answer.amount_out),
	)
	if (!usable.length) return null
	const best = usable.reduce((a, b) => (BigInt(b.answer.amount_out) > BigInt(a.answer.amount_out) ? b : a))
	const { pool, answer } = best
	const amountOut = BigInt(answer.amount_out)
	const minOut = (amountOut * BigInt(10_000 - slippageBps)) / 10_000n

	return {
		venue: 'clmm',
		name: 'Choice pool (legacy)',
		request: req,
		amountIn,
		amountOut,
		minOut,
		slippage: true,
		needsEvm: false,
		signable: !!account,
		// The pool charges its (dynamic) fee on the input.
		fee: { amount: BigInt(answer.fee_amount), denom: source },
		paths: [{ shareBps: 10_000, hops: [{ venue: `Choice CLMM, ${pool.fee / 10_000}% fee tier`, tokenIn: source, tokenOut: target }] }],
		at: Date.now(),
		execute: async () => {
			if (!account) throw new Error('Connect a wallet first.')
			const { executeMsg } = await import('./wasm-msgs')
			return broadcast(
				executeMsg(account.injective, pool.address, { swap_exact_input: { minimum_amount_out: minOut.toString(), recipient: null, deadline: null } }, { denom: source, amount: amountIn.toString() }),
			)
		},
	}
}
