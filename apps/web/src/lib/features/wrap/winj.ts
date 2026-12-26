// wINJ (Injective's WETH9-style wrapped INJ on Injective EVM). Shared by Swap and Portfolio.
// Wrapping is deposit() with INJ as value; unwrapping is withdraw(amount). Both are EVM txs: send them with sendEvmTx().
// wINJ's bank denom is erc20:<address>, so a wrapped balance also shows up in bank balances (MultiVM token standard).
import type { Hex } from '$lib/wallet/wallet.svelte'

export const WINJ_ADDRESS: Hex = '0x0000000088827d2d103ee2d9A6b781773AE03FfB'
export const WINJ_DENOM = `erc20:${WINJ_ADDRESS}`

/** INJ → wINJ, 1:1. `amount` in base units (18 decimals). */
export const wrapTx = (amount: bigint) => ({ to: WINJ_ADDRESS, data: '0xd0e30db0' as Hex, value: amount })

/** wINJ → INJ, 1:1. withdraw(uint256 amount). */
export const unwrapTx = (amount: bigint) => ({
	to: WINJ_ADDRESS,
	data: `0x2e1a7d4d${amount.toString(16).padStart(64, '0')}` as Hex,
})

/** Whether a denom pair is INJ ⇄ wINJ (in either order), which needs a wrap, not a swap. */
export const isWrapPair = (a: string, b: string) => (a === 'inj' && b === WINJ_DENOM) || (a === WINJ_DENOM && b === 'inj')
