// Base units (bigint, what the chain counts) ⇄ human amounts (BigNumber, what the exchange module's prices use), for
// the spot market venue and the Limit tab. Never through a JS float.
import { BigNumber, big } from '$lib/features/trade/math'

/** Base units → human. */
export const human = (raw: bigint, decimals: number) => big(raw.toString()).shiftedBy(-decimals)

/** Human → base units, rounded down (what arrives) or up (what is spent). */
export const baseUnits = (value: BigNumber, decimals: number, mode: 'down' | 'up' = 'down') =>
	BigInt(value.shiftedBy(decimals).integerValue(mode === 'down' ? BigNumber.ROUND_FLOOR : BigNumber.ROUND_CEIL).toFixed())
