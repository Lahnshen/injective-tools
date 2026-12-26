// ERC-20 and Permit2 reads (eth_call) and the approval transactions an EVM swap may need first.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, type Hex } from 'viem'
import { PERMIT2 } from '$lib/injective/config'
import { evmCall } from '$lib/injective/rpc'
import { sendEvmTx, type TxResult } from '$lib/injective/tx'

const permit2Abi = [
	{
		type: 'function',
		name: 'allowance',
		stateMutability: 'view',
		inputs: [
			{ name: 'owner', type: 'address' },
			{ name: 'token', type: 'address' },
			{ name: 'spender', type: 'address' },
		],
		outputs: [
			{ name: 'amount', type: 'uint160' },
			{ name: 'expiration', type: 'uint48' },
			{ name: 'nonce', type: 'uint48' },
		],
	},
	{
		type: 'function',
		name: 'approve',
		stateMutability: 'nonpayable',
		inputs: [
			{ name: 'token', type: 'address' },
			{ name: 'spender', type: 'address' },
			{ name: 'amount', type: 'uint160' },
			{ name: 'expiration', type: 'uint48' },
		],
		outputs: [],
	},
] as const

// A Permit2 allowance this long is enough to sign the swap that follows it.
const PERMIT2_TTL_S = 30 * 60

/** An ERC-20 balance in base units. */
export async function erc20Balance(token: Hex, owner: Hex): Promise<bigint> {
	const data = await evmCall(token, encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [owner] }))
	return decodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', data })
}

async function erc20Allowance(token: Hex, owner: Hex, spender: Hex): Promise<bigint> {
	const data = await evmCall(token, encodeFunctionData({ abi: erc20Abi, functionName: 'allowance', args: [owner, spender] }))
	return decodeFunctionResult({ abi: erc20Abi, functionName: 'allowance', data })
}

async function permit2Allowance(owner: Hex, token: Hex, spender: Hex): Promise<{ amount: bigint; expiration: number }> {
	const data = await evmCall(PERMIT2, encodeFunctionData({ abi: permit2Abi, functionName: 'allowance', args: [owner, token, spender] }))
	const [amount, expiration] = decodeFunctionResult({ abi: permit2Abi, functionName: 'allowance', data })
	return { amount, expiration }
}

/**
 * The approvals a Permit2 spender needs to pull `amount` of `token` from `owner`: the token's allowance to Permit2, then
 * Permit2's allowance to the spender (unexpired). Each for exactly `amount`, never unlimited. An empty list when both
 * already cover it.
 */
export async function permit2Approvals(token: Hex, owner: Hex, spender: Hex, amount: bigint): Promise<{ to: Hex; data: Hex }[]> {
	const [toPermit2, allowed] = await Promise.all([erc20Allowance(token, owner, PERMIT2), permit2Allowance(owner, token, spender)])
	const now = Math.floor(Date.now() / 1000)
	const calls: { to: Hex; data: Hex }[] = []
	if (toPermit2 < amount) calls.push({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PERMIT2, amount] }) })
	// Permit2 refuses a pull at or after `expiration`; a minute of margin for the swap to land.
	if (allowed.amount < amount || allowed.expiration < now + 60)
		calls.push({
			to: PERMIT2,
			data: encodeFunctionData({ abi: permit2Abi, functionName: 'approve', args: [token, spender, amount, now + PERMIT2_TTL_S] }),
		})
	return calls
}

/**
 * Sends EVM calls one after another (each waits for its receipt); resolves with the last one's result. `onStep(i, of)`
 * is called before each call (1-based).
 */
export async function sendInOrder(calls: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }[], onStep?: (step: number, of: number) => void): Promise<TxResult> {
	let last: TxResult | undefined
	for (const [i, call] of calls.entries()) {
		onStep?.(i + 1, calls.length)
		last = await sendEvmTx(call)
	}
	if (!last) throw new Error('Nothing to send.')
	return last
}
