// Mirrors apps/web/src/lib/tokens/types.ts (keep the two in step).
export type TokenKind = 'native' | 'peggy' | 'ibc' | 'factory' | 'evm' | 'cw20' | 'other'

export type Token = {
	/** The bank denom, or 'cw20:<inj1…>' for CW20 contracts. */
	denom: string
	symbol: string
	name: string
	decimals: number
	logo?: string
	kind: TokenKind
	cw20?: string
	erc20?: `0x${string}`
	verified: boolean
	sources: string[]
	priceUsd?: number
	/** The meme launchpad the token was launched on (its page is /memes/…); only for tokens the registry has from there. */
	launchpad?: 'sprout' | 'runup'
}

export type Balance = { denom: string; amount: string }
