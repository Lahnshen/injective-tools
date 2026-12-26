// A token's biggest holders and how many there are, from our API (apps/api/src/lib/tokens/holders.ts): it reads the bank's
// list of owners, a CW20's state, or for a runup.fun coin its own index. A long list takes it up to a minute the first
// time ('reading'); 'unlisted': nobody lists this token's holders but Blockscout.
import { apiGet } from '$lib/api'

export type TokenHolders =
	/** Amounts in base units; `top` at most 100, biggest first; `missing`: the part of the supply nobody was found for yet. */
	| { state: 'ready'; total: number; supply: string; top: { address: string; amount: string }[]; missing?: string }
	| { state: 'reading'; read: number }
	| { state: 'unlisted' }

export const tokenHolders = (denom: string, signal: AbortSignal) => apiGet<TokenHolders>(`/tokens/holders?denom=${encodeURIComponent(denom)}`, { signal })
