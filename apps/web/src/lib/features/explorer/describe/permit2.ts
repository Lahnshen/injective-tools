// Permit2's own calls: what it may move for its owner, let to a contract for an amount and a time (the last approval before a
// swap on Choice), and taken back. The token's approval of Permit2 itself is a call to the token, like any approval.
import { decodeFunctionData, parseAbi, type Address, type Hex } from 'viem'
import { PERMIT2 } from '$lib/injective/config'
import { listed, tokenAmount, tokenName } from './injective-common'
import { address, text, time } from './parts'
import type { Part } from './types'

const abi = parseAbi([
	'function approve(address token, address spender, uint160 amount, uint48 expiration)',
	'function lockdown((address token, address spender)[] approvals)',
])
const UNLIMITED = (1n << 160n) - 1n

type Pair = { token: Address; spender: Address }
export type Permit2Call = { kind: 'allow'; pair: Pair; amount: bigint; until: number } | { kind: 'revoke'; pairs: readonly Pair[] }

/** A call to Permit2, read; undefined when it's to something else, or one this app has no words for. */
export function permit2Call({ to, input }: { to?: string | null; input: Hex }): Permit2Call | undefined {
	if (to?.toLowerCase() !== PERMIT2.toLowerCase()) return
	try {
		const call = decodeFunctionData({ abi, data: input })
		if (call.functionName === 'lockdown') return { kind: 'revoke', pairs: call.args[0] }
		const [token, spender, amount, expiration] = call.args
		return amount === 0n ? { kind: 'revoke', pairs: [{ token, spender }] } : { kind: 'allow', pair: { token, spender }, amount, until: expiration }
	} catch {
		return undefined
	}
}

/** What the call does, in a sentence. */
export async function permit2Summary(call: Permit2Call): Promise<Part[]> {
	const nameOf = async (token: Address) => ((await listed(token)) ? tokenName(`erc20:${token}`) : address(token))
	if (call.kind === 'revoke') {
		const [first, ...more] = call.pairs
		if (!first || more.length) return [text(`Revoke ${call.pairs.length} approvals given through Permit2`)]
		return [text('Revoke the approval of '), address(first.spender), text(' for '), await nameOf(first.token)]
	}
	const { token, spender } = call.pair
	const what = call.amount >= UNLIMITED ? [text('any amount of '), await nameOf(token)] : await tokenAmount(token, call.amount)
	// 0 is Permit2's way of saying "in this block only".
	return [text('Approve '), address(spender), text(' to spend '), ...what, ...(call.until ? [text(' until '), time(call.until * 1000)] : [])]
}
