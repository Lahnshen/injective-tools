// ERC-20 reads on Injective EVM for the memes feature. Plain ERC-20 meme coins aren't bank balances, so their balance
// is read from the token contract.
import { decodeFunctionResult, encodeFunctionData, parseAbi } from 'viem'
import { evmCall } from '$lib/injective/rpc'
import type { Hex } from '$lib/wallet/wallet.svelte'

export const erc20Abi = parseAbi([
	'function balanceOf(address owner) view returns (uint256)',
	'function allowance(address owner, address spender) view returns (uint256)',
	'function approve(address spender, uint256 amount) returns (bool)',
])

/** A view call on Injective EVM, encoded and decoded with viem. */
export async function read<const A extends readonly unknown[]>(to: Hex, abi: A, functionName: string, args: readonly unknown[] = []): Promise<unknown> {
	const data = encodeFunctionData({ abi, functionName, args } as never)
	return decodeFunctionResult({ abi, functionName, data: await evmCall(to, data) } as never)
}

export const balanceOf = async (token: Hex, owner: Hex) => (await read(token, erc20Abi, 'balanceOf', [owner])) as bigint
export const allowance = async (token: Hex, owner: Hex, spender: Hex) => (await read(token, erc20Abi, 'allowance', [owner, spender])) as bigint
