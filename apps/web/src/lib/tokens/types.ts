// Shared token model, the same shape the API's GET /api/tokens returns (apps/api/src/types.ts mirrors it).

/** How a token exists on Injective. */
export type TokenKind =
	| 'native' // inj
	| 'peggy' // peggy0x… (Ethereum via Peggy)
	| 'ibc' // ibc/…
	| 'factory' // factory/<creator>/<subdenom> (tokenfactory), incl. CW20-adapter denoms factory/<adapter>/<cw20>
	| 'evm' // erc20:0x… bank denom of an ERC20 deployed on Injective EVM (MultiVM)
	| 'cw20' // a CW20 contract (inj1…), not a bank denom
	| 'other'

export type Token = {
	/** Unique id. The bank denom for bank tokens ('inj', 'peggy0x…', 'ibc/…', 'factory/…', 'erc20:0x…'); 'cw20:<inj1…>' for CW20 contracts. */
	denom: string
	symbol: string
	name: string
	decimals: number
	logo?: string
	kind: TokenKind
	/** CW20 contract address: for kind 'cw20', and for CW20-adapter factory denoms (the CW20 behind them). */
	cw20?: string
	/** The token's ERC20 address on Injective EVM (chain 1776) when it has one (MultiVM token pair). */
	erc20?: `0x${string}`
	/** Listed as verified by an official or curated list (InjectiveLabs list, Choice's vouched list). */
	verified: boolean
	/** Where the token was found: 'injective-lists' | 'choice' | 'sprout' | 'runup' | 'chain' …; 'placeholder' when nowhere. */
	sources: string[]
	/** Latest USD price, when known. */
	priceUsd?: number
	/** The meme launchpad the token was launched on (sprout.fun, runup.fun); set on tokens the registry added from there. */
	launchpad?: 'sprout' | 'runup'
}

/** A balance of one token, in base units. */
export type Balance = { denom: string; amount: string }
