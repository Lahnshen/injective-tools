// Where a market is traded in the app: perps on /perps, spot pairs on Swap's limit tab. Plain strings, no sdk-ts, so the
// /trade redirect can use them without loading it.
import type { Market } from './markets'

export const perpUrl = (marketId: string) => `/perps?m=${encodeURIComponent(marketId)}`

export const spotUrl = (baseDenom: string, quoteDenom: string) => `/swap?from=${encodeURIComponent(quoteDenom)}&to=${encodeURIComponent(baseDenom)}&tab=limit`

export const marketUrl = (m: Market) => (m.kind === 'spot' && m.baseDenom ? spotUrl(m.baseDenom, m.quoteDenom) : perpUrl(m.id))
