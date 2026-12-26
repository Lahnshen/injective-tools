// Direct trading on a meme launchpad's bonding curve (sprout.fun LaunchpadCore, runup.fun per-coin market), for the coin's
// page and as a venue of Swap. Everything here is an Injective EVM call: quotes via eth_call, trades via sendEvmTx() (the
// caller sends the calls in order).
// Calls, selectors and gas limits: docs/research/memes.md §1.4 (sprout) and §2.4 (runup).
import { encodeFunctionData, parseAbi, zeroAddress } from 'viem'
import { ApiError, apiGet } from '$lib/api'
import { EvmRevert } from '$lib/injective/rpc'
import type { Hex } from '$lib/wallet/wallet.svelte'
import { allowance, erc20Abi, read } from './evm'

/** A token's launchpad venue, as /api/memes/venue/:token returns it. */
export type CurveVenue = {
	launchpad: 'sprout' | 'runup'
	/** The launch token (ERC-20). */
	token: Hex
	/** What the curve is priced in: its bank-style denom ('inj' for INJ-quoted sprout launches, 'erc20:0x…' otherwise). */
	quoteDenom: string
	/** Whether this module can trade it. false before trading opens, once graduated to an external pool (sprout), or while paused (runup maintenance). */
	tradable: boolean
	/**
	 * Set once graduated: 'choice' (a Choice v2 pool: route through Choice) or 'choice-cosmwasm' (a legacy Choice CLMM pool)
	 * for sprout, with tradable false; 'in-place' for runup, whose market becomes a pool and keeps trading here (tradable).
	 */
	graduatedTo?: string
	tradeFeeBps: number
	/** The coin's page id in the app: /memes/<launchId>. */
	launchId: string
	/** Where trades go: sprout's LaunchpadCore, or the runup coin's market. */
	contract: Hex
	/** Sprout: the launch id on its core (decimal string; not the sprout API's id). */
	curveId?: string
	/** The quote asset's ERC-20 (wINJ for INJ-quoted sprout launches, which trade native INJ). */
	quoteToken: Hex
	quoteDecimals: number
	quoteSymbol: string
	/** Sprout INJ-quoted launches: buyNative (INJ as value) and sellNative (pays INJ). */
	nativeQuote: boolean
}

export type CurveQuote = {
	/** Base units of what you receive (tokens on a buy, quote asset on a sell), after fees. */
	amountOut: bigint
	/** Base units of the input actually used (a buy that completes the curve can use less). */
	amountInUsed: bigint
	/** Fee in quote-asset base units. */
	fee: bigint
}

export type EvmCall = { to: Hex; data: Hex; value?: bigint; gas?: bigint }

export const sproutAbi = parseAbi([
	'function quoteBuy(uint256 launchId, uint256 pairIn, address account) view returns (uint256 tokenOut, uint256 fee, uint256 refund)',
	'function quoteSell(uint256 launchId, uint256 tokenIn, address account) view returns (uint256 pairOut, uint256 fee)',
	'function buy(uint256 launchId, uint256 pairIn, uint256 minTokenOut, address referrer, uint256 deadline) returns (uint256)',
	'function buyNative(uint256 launchId, uint256 minTokenOut, address referrer, uint256 deadline) payable returns (uint256)',
	'function sell(uint256 launchId, uint256 tokenIn, uint256 minPairOut, uint256 deadline) returns (uint256)',
	'function sellNative(uint256 launchId, uint256 tokenIn, uint256 minPairOut, uint256 deadline) returns (uint256)',
])
export const runupAbi = parseAbi([
	'function quoteBuy(uint256 maximum) view returns (uint256 spent, uint256 out, uint256 fee, bool graduates)',
	'function quoteSell(uint256 input) view returns (uint256 out, uint256 fee)',
	'function buy(uint256 maximum, uint256 minimum, address recipient, uint256 deadline, bool expectedActive) returns (uint256 spent, uint256 out)',
	'function sell(uint256 input, uint256 minimum, address recipient, uint256 deadline, bool expectedActive) returns (uint256 out)',
	'function active() view returns (bool)',
	'function maintenance() view returns (bool)',
	'function token() view returns (address)',
])

// The launchpads' own frontends: sprout's gas limits (bundle `jr`) and deadlines; runup lets the wallet estimate gas.
const SPROUT_GAS = { buyNative: 1_500_000n, buy: 1_200_000n, sellNative: 1_000_000n, sell: 650_000n }
const APPROVE_GAS = 100_000n
const SPROUT_DEADLINE_S = 300
const RUNUP_DEADLINE_S = 120
/** runup's MIN_TRADE(): 0.01 USDC, on a buy's input and on a sell's output before the fee (smaller ones revert). */
const RUNUP_MIN_TRADE = 10_000n
const RUNUP_MIN_MESSAGE = 'The minimum trade on runup.fun is 0.01 USDC.'
/** A quote needs some account; any address gives a public quote. */
const QUOTE_ACCOUNT: Hex = '0x000000000000000000000000000000000000dEaD'

/** A venue the chain doesn't back, or one for another token: nothing is quoted from it or signed. */
export class UnknownLaunchpad extends Error {}

const VENUE_TTL_MS = 60_000
const venues = new Map<string, { at: number; venue: Promise<CurveVenue | null> }>()

/** The bonding-curve venue for a token address, or null when it is not a sprout/runup launch. Cached per token. */
export async function curveFor(token: Hex): Promise<CurveVenue | null> {
	const key = token.toLowerCase()
	const hit = venues.get(key)
	if (hit && Date.now() - hit.at < VENUE_TTL_MS) return hit.venue
	const venue = apiGet<CurveVenue>(`/memes/venue/${token}`).then(
		(v) => {
			if (v.token.toLowerCase() !== key) throw new UnknownLaunchpad('The launchpad answered for a different token.')
			return v
		},
		(err) => {
			if (err instanceof ApiError && err.status === 404) return null
			throw err
		},
	)
	venue.catch(() => venues.delete(key)) // a failure isn't remembered
	venues.set(key, { at: Date.now(), venue })
	return venue
}

// --- Which contracts a trade may go to ---
// The venue comes from the app's API, which checks it on chain; the app checks it again before quoting or signing, so
// neither the API nor the launchpads' own APIs ever pick the contract a user approves and pays.

/** sprout.fun's LaunchpadCores (docs/research/memes.md §1.2), lower case: current, older, legacy. */
export const SPROUT_CORES = new Set(['0x1333692eb905823df110762525c26f7489bb9300', '0xd948740da926e8908a08414879490d0d8f96d463', '0xebf62508f322137ee0986935ee3b4a60a3f0d227'])
/** runup.fun's factory (§2.2): a coin's market is the one its launches(index) names. */
const RUNUP_FACTORY: Hex = '0x6a00c8Cb5Fb5aAac9C91A2649bd42a26Ca3dEeE1'

export const launchpadAbi = parseAbi([
	// sprout cores: getLaunchByToken reverts for a token that is no launch of that core.
	'function getLaunchByToken(address token) view returns (uint256)',
	'function getLaunchToken(uint256 launchId) view returns (address)',
	// runup factory.
	'function launches(uint256) view returns (address token, address market, address vault, address schedule, address adapter, address creator, bytes32 marketId, bool shortThesis, uint8 leverage, uint8 profile, uint8 preset)',
])

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Whether the chain backs the venue: a sprout trade goes to one of sprout's cores, where this token is the launch with
 * the venue's id (both ways); a runup trade goes to the market the factory lists for this coin's index and token.
 * Throws when the chain can't be read.
 */
async function backedByChain(v: CurveVenue): Promise<boolean> {
	if (v.launchpad === 'sprout') {
		if (!SPROUT_CORES.has(v.contract.toLowerCase()) || !/^\d{1,12}$/.test(v.curveId ?? '')) return false
		const id = BigInt(v.curveId!)
		try {
			const [byToken, token] = await Promise.all([read(v.contract, launchpadAbi, 'getLaunchByToken', [v.token]), read(v.contract, launchpadAbi, 'getLaunchToken', [id])])
			return byToken === id && typeof token === 'string' && same(token, v.token)
		} catch (err) {
			if (err instanceof EvmRevert) return false
			throw err
		}
	}
	const index = /^runup:(\d{1,9})$/.exec(v.launchId)?.[1]
	if (index === undefined) return false
	try {
		const [token, market] = (await read(RUNUP_FACTORY, launchpadAbi, 'launches', [BigInt(index)])) as readonly [Hex, Hex, ...unknown[]]
		return same(token, v.token) && same(market, v.contract)
	} catch (err) {
		if (err instanceof EvmRevert) return false
		throw err
	}
}

/** Each venue's answer, for the session (a launch's contract never changes); a failed read is asked again. */
const backed = new Map<string, Promise<boolean>>()

/** Throws unless the chain backs the venue's contract (backedByChain). Nothing is quoted from it or signed before. */
async function assertLaunchpad(v: CurveVenue): Promise<void> {
	const key = [v.launchpad, v.token, v.contract, v.curveId ?? '', v.launchId].join('|').toLowerCase()
	let answer = backed.get(key)
	if (!answer) {
		answer = backedByChain(v)
		backed.set(key, answer)
		answer.catch(() => backed.delete(key))
	}
	if (!(await answer)) throw new UnknownLaunchpad('This launch’s contract isn’t a known launchpad contract.')
}

/** A quote's failure in words: a revert means the curve won't take this amount; anything else is the node's message. */
function quoteError(v: CurveVenue, side: 'buy' | 'sell', err: unknown): Error {
	const message = err instanceof Error ? err.message : String(err)
	// Anything but a revert is the node failing (a timeout, a gRPC error): its raw text means nothing to the trader.
	if (!/execution reverted/i.test(message)) return new Error('The node didn’t answer the quote. Trying again shortly.')
	// A runup sell reverts below the minimum trade (its USDC out); that is the usual reason for one that reverts.
	if (v.launchpad === 'runup' && side === 'sell') return new Error(`${RUNUP_MIN_MESSAGE} Sell a larger amount.`)
	const reason = message.replace(/^.*execution reverted:?\s*/i, '').trim()
	return new Error(`The curve refused this amount${reason ? ` (${reason})` : ''}.`)
}

/** Quote buying with `amountIn` of the quote asset, or selling `amountIn` tokens. `account` is the trader (quotes may depend on it). */
export async function curveQuote(v: CurveVenue, side: 'buy' | 'sell', amountIn: bigint, account: Hex): Promise<CurveQuote> {
	if (amountIn <= 0n) return { amountOut: 0n, amountInUsed: 0n, fee: 0n }
	if (v.launchpad === 'runup' && side === 'buy' && amountIn < RUNUP_MIN_TRADE) throw new Error(RUNUP_MIN_MESSAGE)
	await assertLaunchpad(v)
	const who = account || QUOTE_ACCOUNT
	try {
		if (v.launchpad === 'sprout') {
			const id = BigInt(v.curveId ?? '0')
			if (side === 'buy') {
				const [tokenOut, fee, refund] = (await read(v.contract, sproutAbi, 'quoteBuy', [id, amountIn, who])) as readonly [bigint, bigint, bigint]
				return { amountOut: tokenOut, amountInUsed: amountIn - refund, fee }
			}
			const [pairOut, fee] = (await read(v.contract, sproutAbi, 'quoteSell', [id, amountIn, who])) as readonly [bigint, bigint]
			return { amountOut: pairOut, amountInUsed: amountIn, fee }
		}
		if (side === 'buy') {
			const [spent, out, fee] = (await read(v.contract, runupAbi, 'quoteBuy', [amountIn])) as readonly [bigint, bigint, bigint, boolean]
			return { amountOut: out, amountInUsed: spent, fee }
		}
		const [out, fee] = (await read(v.contract, runupAbi, 'quoteSell', [amountIn])) as readonly [bigint, bigint]
		return { amountOut: out, amountInUsed: amountIn, fee }
	} catch (err) {
		throw quoteError(v, side, err)
	}
}

/** approve(spender, amount) on `token`, only when the owner's allowance is below `amount`. Exact amount, never unlimited. */
async function approveIfShort(token: Hex, owner: Hex, spender: Hex, amount: bigint): Promise<EvmCall[]> {
	if ((await allowance(token, owner, spender)) >= amount) return []
	return [{ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }), gas: APPROVE_GAS }]
}

const deadline = (seconds: number) => BigInt(Math.floor(Date.now() / 1000) + seconds)

/**
 * The EVM calls to make the trade, in order: an ERC-20 approve first when the current allowance is short, then the trade.
 * `minOut` is the slippage floor in base units of what you receive.
 */
export async function curveTxs(v: CurveVenue, side: 'buy' | 'sell', amountIn: bigint, minOut: bigint, account: Hex): Promise<EvmCall[]> {
	if (!v.tradable) throw new Error(v.graduatedTo ? 'This coin has graduated: it trades on its pool now, not on the curve.' : 'This coin can’t be traded on its curve right now.')
	if (amountIn <= 0n) throw new Error('Enter an amount.')
	await assertLaunchpad(v)

	if (v.launchpad === 'sprout') {
		const id = BigInt(v.curveId ?? '0')
		const until = deadline(SPROUT_DEADLINE_S)
		if (side === 'buy') {
			if (v.nativeQuote)
				return [{ to: v.contract, data: encodeFunctionData({ abi: sproutAbi, functionName: 'buyNative', args: [id, minOut, zeroAddress, until] }), value: amountIn, gas: SPROUT_GAS.buyNative }]
			return [
				...(await approveIfShort(v.quoteToken, account, v.contract, amountIn)),
				{ to: v.contract, data: encodeFunctionData({ abi: sproutAbi, functionName: 'buy', args: [id, amountIn, minOut, zeroAddress, until] }), gas: SPROUT_GAS.buy },
			]
		}
		const fn = v.nativeQuote ? 'sellNative' : 'sell'
		return [
			...(await approveIfShort(v.token, account, v.contract, amountIn)),
			{ to: v.contract, data: encodeFunctionData({ abi: sproutAbi, functionName: fn, args: [id, amountIn, minOut, until] }), gas: SPROUT_GAS[fn] },
		]
	}

	// runup: buy/sell on the coin's market. expectedActive must match the market (false on the curve, true once graduated).
	if (side === 'buy' && amountIn < RUNUP_MIN_TRADE) throw new Error(RUNUP_MIN_MESSAGE)
	const [active, maintenance] = await Promise.all([read(v.contract, runupAbi, 'active') as Promise<boolean>, read(v.contract, runupAbi, 'maintenance') as Promise<boolean>])
	if (maintenance) throw new Error('This market is paused for maintenance. Try again later.')
	const until = deadline(RUNUP_DEADLINE_S)
	return [
		...(await approveIfShort(side === 'buy' ? v.quoteToken : v.token, account, v.contract, amountIn)),
		{ to: v.contract, data: encodeFunctionData({ abi: runupAbi, functionName: side, args: [amountIn, minOut, account, until, active] }) },
	]
}
