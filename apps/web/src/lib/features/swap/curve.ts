// Venue: a meme launch's own bonding curve (sprout.fun LaunchpadCore, runup.fun market), through $lib/features/memes/curves.
// Applies when one side is a launch token still trading on its curve and the other side is that curve's quote asset.
// EVM wallets only. A curve that refuses the amount is "no route"; a launchpad that can't be reached is a failure to
// report (the next refresh asks again). Until the curves module exists ("not implemented"), the venue is unavailable.
import { curveFor, curveQuote, curveTxs, UnknownLaunchpad, type CurveVenue } from '$lib/features/memes/curves'
import type { Hex } from '$lib/wallet/wallet.svelte'
import { Refused } from './choice-vet'
import { sendInOrder } from './evm'
import { chainErc20, normalizeDenom } from './forms'
import type { Quote, SwapRequest } from './types'

// Quotes may depend on the trader; before a wallet connects any address gives the public price.
const ANYONE: Hex = '0x000000000000000000000000000000000000dEaD'

const sameDenom = (a: string, b: string) => normalizeDenom(a) === normalizeDenom(b)
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const notImplemented = (err: unknown) => /not implemented/i.test(message(err))

async function tradableCurve(token: Hex | undefined, quoteDenom: string): Promise<CurveVenue | null> {
	if (!token) return null
	const venue = await curveFor(token)
	return venue?.tradable && sameDenom(venue.quoteDenom, quoteDenom) ? venue : null
}

/** A quote from the launch's curve, or null when neither side is a tradable launch quoted in the other side. */
export async function quoteCurve(req: SwapRequest): Promise<Quote | null> {
	const { from, to, amountIn, slippageBps, account } = req
	let venue: CurveVenue | null
	let side: 'buy' | 'sell'
	try {
		// The launch token's address as the chain has it: a list's word could point the trade at another coin.
		const [toErc20, fromErc20] = await Promise.all([chainErc20(to), chainErc20(from)])
		const buyVenue = await tradableCurve(toErc20, from.denom)
		venue = buyVenue ?? (await tradableCurve(fromErc20, to.denom))
		side = buyVenue ? 'buy' : 'sell'
	} catch (err) {
		if (notImplemented(err)) return null
		if (err instanceof UnknownLaunchpad) throw new Refused(err.message)
		throw err
	}
	if (!venue) return null
	const trader = account?.evm ?? ANYONE
	let q: Awaited<ReturnType<typeof curveQuote>>
	try {
		q = await curveQuote(venue, side, amountIn, trader)
	} catch (err) {
		// curveQuote words a revert as "The curve refused this amount (…)": no route at this size.
		if (notImplemented(err) || /refused this amount/i.test(message(err))) return null
		// A contract the chain doesn't back as this coin's launchpad: shown as refused, never signed.
		if (err instanceof UnknownLaunchpad) throw new Refused(err.message)
		throw err
	}
	if (q.amountOut <= 0n) return null
	const v = venue
	const minOut = (q.amountOut * BigInt(10_000 - slippageBps)) / 10_000n
	const calls = () => curveTxs(v, side, q.amountInUsed, minOut, trader)
	return {
		venue: 'curve',
		// A runup coin that graduated keeps trading on its market, which is a pool now.
		name: v.launchpad === 'sprout' ? 'sprout.fun curve' : v.graduatedTo ? 'runup.fun pool' : 'runup.fun curve',
		request: req,
		amountIn: q.amountInUsed,
		amountOut: q.amountOut,
		minOut,
		slippage: true,
		needsEvm: true,
		signable: !!account?.canEvm,
		fee: { amount: q.fee, denom: normalizeDenom(v.quoteDenom) },
		at: Date.now(),
		// curveTxs puts an approve first when the allowance is short: everything before the trade is the approval.
		approval: account
			? async () => {
					const before = (await calls()).slice(0, -1)
					if (!before.length) return null
					return {
						symbol: from.symbol,
						count: before.length,
						run: async (onStep) => {
							const now = (await calls()).slice(0, -1)
							if (!now.length) throw new Error(`${from.symbol} is already approved. Swap now.`)
							return sendInOrder(now, onStep)
						},
					}
				}
			: undefined,
		execute: async () => sendInOrder(await calls()),
	}
}
