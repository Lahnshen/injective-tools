// Blockscout, Injective's EVM explorer, and whether its lists can be taken for whole. It was down for most of December 2026
// and came back on the 26th with an empty index: it answers at once, but knows only what happened since, and nothing in a
// list says that the rest is missing (a wallet full of meme coins came back as one that holds none).
import { cached } from './cache'

export const BLOCKSCOUT = 'https://blockscout.injective.network'

/** How long its word holds: filling an index takes days, and an outage is waited for only once in this long. */
const HOLDS_MS = 5 * 60_000
const WAIT_MS = 3_000

/** Whether it answers and says it has read every block. Never throws: an index nobody can vouch for isn't whole. */
export const hasWholeChain = (): Promise<boolean> =>
	cached('blockscout:whole-chain', HOLDS_MS, async () => {
		try {
			const res = await fetch(`${BLOCKSCOUT}/api/v2/main-page/indexing-status`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(WAIT_MS) })
			return res.ok && ((await res.json()) as { finished_indexing_blocks?: unknown }).finished_indexing_blocks === true
		} catch {
			return false
		}
	})
