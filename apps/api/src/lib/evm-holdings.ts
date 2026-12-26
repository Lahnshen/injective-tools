// What an address holds on Injective EVM when Blockscout can't say: it's down, or hasn't read the whole chain
// (blockscout.ts). Blockscout lists every token an address holds; the chain can't, so there each token the caller knows is
// asked how much of it the address has.
import { erc20Abi, type Hex } from 'viem'
import { hasWholeChain } from './blockscout'
import { UpstreamError } from './http'
import { readMany } from './memes/rpc'

/**
 * How much `owner` holds of each token: its lower-case address → the amount, zeros left out. For ERC-721 collections too,
 * whose balanceOf (how many NFTs) looks the same.
 */
export async function heldOf(owner: Hex, tokens: readonly Hex[]): Promise<Map<Hex, bigint>> {
	const amounts = await readMany(tokens.map((to) => ({ to, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })))
	const held = new Map<Hex, bigint>()
	let unread = 0
	tokens.forEach((token, i) => {
		const amount = amounts[i]
		if (typeof amount !== 'bigint') unread++
		else if (amount > 0n) held.set(token.toLowerCase() as Hex, amount)
	})
	// A broken contract or two is usual; when most don't answer, it's the node.
	if (unread > tokens.length / 2) throw new UpstreamError('Most balances could not be read from the EVM RPC')
	return held
}

/** After Blockscout hung or broke, nobody waits for it again for this long. */
const DOWN_MS = 60_000
let downUntil = 0

/** What `ask` gets from Blockscout, or what `onChain` reads when Blockscout can't answer, or its answer would be too short. */
export async function orOnChain<T>(ask: () => Promise<T>, onChain: () => Promise<T>): Promise<T> {
	if (Date.now() >= downUntil) {
		try {
			if (await hasWholeChain()) return await ask()
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err)
			console.warn('Blockscout has no answer, reading on chain:', message)
			// A 404 is quick, and may only mean that it never saw this address.
			if (!/ 404\b/.test(message)) downUntil = Date.now() + DOWN_MS
		}
	}
	return onChain()
}
