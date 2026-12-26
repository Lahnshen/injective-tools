// Addresses and endpoints for the meme launchpads (docs/research/memes.md).
import type { Hex } from './types'

export const SPROUT_API = 'https://api.trysprout.fun'

/** USDC on Injective EVM (6 decimals); bank denom erc20:<this>. Runup's only quote asset. */
export const USDC: Hex = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
export const USDC_DENOM = `erc20:${USDC}`
export const WINJ: Hex = '0x0000000088827d2d103ee2d9A6b781773AE03FfB'

// --- sprout.fun ---
/** Every LaunchpadCore (same buy/sell ABI): current, older, legacy. */
export const SPROUT_CORES: Hex[] = ['0x1333692eB905823df110762525c26f7489BB9300', '0xd948740da926e8908a08414879490d0d8f96d463', '0xebf62508f322137ee0986935ee3b4a60a3f0d227']

/** Sprout's quoteAsset enum → the pair asset. 6/7/9 are the 300-bps variants of INJ/USDC/SPROUT. */
export const SPROUT_QUOTES: Record<number, { symbol: string; token: Hex; native: boolean }> = {
	1: { symbol: 'INJ', token: WINJ, native: true },
	6: { symbol: 'INJ', token: WINJ, native: true },
	2: { symbol: 'USDC', token: USDC, native: false },
	7: { symbol: 'USDC', token: USDC, native: false },
	3: { symbol: 'SAI', token: '0x8Dc3ECb97E6E5f08cd490bA3089DA0BB9D59ccB4', native: false },
	8: { symbol: 'SPROUT', token: '0x503f2A7bAc1E2ff2800Aa92EdB82abeF0bFA631E', native: false },
	9: { symbol: 'SPROUT', token: '0x503f2A7bAc1E2ff2800Aa92EdB82abeF0bFA631E', native: false },
}

// --- runup.fun (never called directly: everything is on chain) ---
export const RUNUP_FACTORY: Hex = '0x6a00c8Cb5Fb5aAac9C91A2649bd42a26Ca3dEeE1'
/** Traded(address indexed trader, address indexed recipient, bool buy, uint256 quoteAmount, uint256 tokens, uint256 fee). */
export const TRADED_TOPIC: Hex = '0xbb0b74e850d686d20d909509340e4d213c3bb33ba34ef449308b6e16211d0050'
/** CoinLaunched(uint256 indexed index, address indexed creator, address indexed market, …). */
export const COIN_LAUNCHED_TOPIC: Hex = '0x77baf021f8beb567aae39678d25cf074a18b14fe354c3c6678fa3b38c77d18ac'

export const TOKEN_DECIMALS = 18
export const TOTAL_SUPPLY = 10n ** 27n // 1e9 whole tokens: both launchpads mint exactly this
