// What became of a transaction that was signed and sent when nobody said: no block had it in time, or the connection
// dropped as it went out. It can get into a block until its timeout height and never after, so there's always an answer
// in the end; until then, sending the same thing again could pay twice.
import { lcd } from './rpc'

/** The chain is well past the timeout height, and node after node doesn't know the transaction: one may lag behind. */
const LAG_BLOCKS = 20
const TIMES_MISSING = 3
const ASK_AGAIN_MS = 3_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** In a block (code 0: it went through, else `raw` is the chain's reason), or 'never': it didn't get into one and can't. */
export type Fate = { code: number; raw: string; height: number } | 'never'

/**
 * Asks the node at `node` until it knows, through network failures too. Undefined when it still doesn't know after
 * `forMs`.
 */
export async function fateOf(tx: { txHash: string; timeoutHeight: number }, node: string, forMs = Infinity): Promise<Fate | undefined> {
	const until = Date.now() + forMs
	for (let missing = 0; Date.now() < until; await sleep(ASK_AGAIN_MS)) {
		try {
			// The height first: a block that comes in between the two questions then can't be missed.
			const { block } = await lcd<{ block: { header: { height: string } } }>('/cosmos/base/tendermint/v1beta1/blocks/latest', undefined, node)
			const found = await findTx(tx.txHash, node)
			if (found) return found
			if (Number(block.header.height) > tx.timeoutHeight + LAG_BLOCKS && ++missing >= TIMES_MISSING) return 'never'
		} catch {
			// No connection: nothing is known yet.
		}
	}
}

/** A transaction in a block, by hash; undefined when no block has it. Throws when the node can't say. */
async function findTx(hash: string, node: string): Promise<Exclude<Fate, 'never'> | undefined> {
	try {
		const { tx_response: tx } = await lcd<{ tx_response: { code: number; raw_log: string; height: string } }>(`/cosmos/tx/v1beta1/txs/${hash}`, undefined, node)
		return { code: tx.code, raw: tx.raw_log, height: Number(tx.height) }
	} catch (err) {
		if (err instanceof Error && /tx not found/i.test(err.message)) return
		throw err
	}
}
