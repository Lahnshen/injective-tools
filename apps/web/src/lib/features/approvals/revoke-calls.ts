// The calls that take an EVM approval back (pure: revoke.ts simulates and sends them).
import { encodeFunctionData, erc20Abi, parseAbi, type Hex } from 'viem'
import { PERMIT2 } from '$lib/injective/config'
import type { Approval } from './types'

const ZERO: Hex = '0x0000000000000000000000000000000000000000'

const abi = parseAbi([
	'function decreaseAllowance(address spender, uint256 subtractedValue) returns (bool)',
	'function setApprovalForAll(address operator, bool approved)',
	'function approve(address to, uint256 tokenId)',
	'function lockdown((address token, address spender)[] approvals)',
])

export type EvmCall = { to: Hex; data: Hex }

/** approve(spender, 0) on the token. */
export const zeroApprove = (a: Approval): EvmCall => ({ to: a.token as Hex, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [a.spender as Hex, 0n] }) })

/** decreaseAllowance(spender, all of it): for the tokens whose approve refuses to go to 0 directly. */
export const decrease = (a: Approval): EvmCall => ({ to: a.token as Hex, data: encodeFunctionData({ abi, functionName: 'decreaseAllowance', args: [a.spender as Hex, BigInt(a.allowance)] }) })

/** The call that takes back one operator approval: setApprovalForAll(operator, false), or one NFT's approve(0x0, id). */
export function operatorRevoke(a: Approval): EvmCall {
	const data = a.tokenId
		? encodeFunctionData({ abi, functionName: 'approve', args: [ZERO, BigInt(a.tokenId)] })
		: encodeFunctionData({ abi, functionName: 'setApprovalForAll', args: [a.spender as Hex, false] })
	return { to: a.token as Hex, data }
}

/** Permit2's lockdown of every given Permit2 allowance at once. */
export const lockdown = (list: Approval[]): EvmCall => ({
	to: PERMIT2,
	data: encodeFunctionData({ abi, functionName: 'lockdown', args: [list.map((a) => ({ token: a.token as Hex, spender: a.spender as Hex }))] }),
})
