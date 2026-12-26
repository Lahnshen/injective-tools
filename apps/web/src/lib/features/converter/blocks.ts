// The chain's latest block and the average time between blocks: two reads of the explorer API, enough to say about when
// any height was (or will be) made.
import { block, latestBlocks } from '$lib/features/explorer/api'

/** How far back the average is taken: about a day of blocks. */
const SPAN = 100_000

export type Pace = { height: number; at: number; msPerBlock: number }

export async function chainPace(signal?: AbortSignal): Promise<Pace> {
	const [latest] = await latestBlocks(1, signal)
	if (!latest) throw new Error('The explorer has no blocks.')
	const before = await block(latest.height - SPAN, signal)
	const at = latest.block_unix_timestamp
	return { height: latest.height, at, msPerBlock: (at - before.block.block_unix_timestamp) / SPAN }
}
