// Trades on the EVM venues this app uses, read from their call data: swaps through Choice's aggregator, and coins bought
// and sold on the launchpads' curves. It's what was asked for: what was really paid and received is in the token
// transfers.
import { decodeFunctionData, zeroAddress, type Abi, type Address, type Hex } from 'viem'
import { curveFor, launchpadAbi, runupAbi, sproutAbi, SPROUT_CORES, type CurveVenue } from '$lib/features/memes/curves'
import { read } from '$lib/features/memes/evm'
import { LAUNCHPAD_NAME } from '$lib/features/memes/types'
import { aggregatorAbi, CHOICE_AGGREGATOR } from '$lib/features/swap/choice-vet'
import { WINJ_ADDRESS } from '$lib/features/wrap/winj'
import { addressPath } from '../links'
import { tokenAmount, tokenName } from './injective-common'
import { memo } from './lookups'
import { address, amount, link, text } from './parts'
import type { Part } from './types'

type Call = { to: Address; input: Hex; value: bigint }
export type TradeKind = 'swap' | 'buy' | 'sell'
type Trade = { kind: TradeKind; summary: Part[] }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** A call read with an ABI; undefined when it's none of its functions. */
function decode<const A extends Abi>(abi: A, data: Hex) {
	try {
		return decodeFunctionData({ abi, data })
	} catch {
		return undefined
	}
}

const sideOf = (method = ''): 'buy' | 'sell' | undefined => (/^buy/.test(method) ? 'buy' : /^sell/.test(method) ? 'sell' : undefined)

/**
 * The trade a call is, as far as its contract's address tells: Choice's, or one of sprout.fun's. Each coin of runup.fun
 * has a contract of its own, which only the chain tells from any other (tradeOf).
 */
export function tradeKind({ to, input }: Pick<Call, 'to' | 'input'>): TradeKind | undefined {
	if (same(to, CHOICE_AGGREGATOR)) return decode(aggregatorAbi, input) && 'swap'
	return SPROUT_CORES.has(to.toLowerCase()) ? sideOf(decode(sproutAbi, input)?.functionName) : undefined
}

/** The trade a call makes, in a sentence; undefined when it isn't one. */
export const tradeOf = (call: Call): Promise<Trade | undefined> => (same(call.to, CHOICE_AGGREGATOR) ? swap(call) : curveTrade(call))

async function swap({ to, input, value }: Call): Promise<Trade | undefined> {
	const route = decode(aggregatorAbi, input)?.args[0]
	if (!route) return
	const { currencyIn, currencyOut, amountIn, minimumReceive } = route
	// The aggregator wraps the INJ sent along itself, and may then name it wINJ.
	const inj = value === amountIn && same(currencyIn, WINJ_ADDRESS)
	const [paid, least] = await Promise.all([currency(inj ? zeroAddress : currencyIn, amountIn), currency(currencyOut, minimumReceive)])
	return { kind: 'swap', summary: [text('Swap '), ...paid, text(' for at least '), ...least, text(' via '), address(to)] }
}

/** An amount of what the aggregator trades: INJ is the zero address. */
const currency = async (token: Address, raw: bigint): Promise<Part[]> => (token === zeroAddress ? [amount('inj', raw)] : tokenAmount(token, raw))

async function curveTrade({ to, input, value }: Call): Promise<Trade | undefined> {
	const sprout = SPROUT_CORES.has(to.toLowerCase())
	const call = decode(sprout ? sproutAbi : runupAbi, input)
	const kind = sideOf(call?.functionName)
	if (!call || !kind) return
	const args = call.args as readonly bigint[]
	const amountIn = call.functionName === 'buyNative' ? value : args[sprout ? 1 : 0]!
	const coin = await coinOf(sprout ? `${to}/${args[0]}` : to).catch(() => undefined)
	if (!coin) return sprout ? { kind, summary: [text(`${kind === 'buy' ? 'Buy' : 'Sell'} a coin on `), link(addressPath(to), LAUNCHPAD_NAME.sprout)] } : undefined
	const what = kind === 'buy' ? [text('Buy '), await tokenName(`erc20:${coin.token}`), text(' with '), amount(coin.quoteDenom, amountIn)] : [text('Sell '), ...(await tokenAmount(coin.token, amountIn))]
	return { kind, summary: [...what, text(' on '), link(addressPath(to), LAUNCHPAD_NAME[coin.launchpad])] }
}

/** The coin a launchpad's contract trades: one of a sprout.fun core's launches (`core/launch`), or a runup.fun market's own. */
const coinOf = memo(async (key: string): Promise<CurveVenue | undefined> => {
	const [contract, launch] = key.split('/') as [Address, string?]
	const token = (await (launch ? read(contract, launchpadAbi, 'getLaunchToken', [BigInt(launch)]) : read(contract, runupAbi, 'token'))) as Address
	const venue = await curveFor(token)
	// Any contract can say it trades a coin: this is the one the launchpad trades it on.
	return venue && same(venue.contract, contract) ? { ...venue, token } : undefined
})
