// What a block page reads: the block and the one before it (for the time between them), every transaction in it (the
// explorer API, 100 a page), and from the node what the explorer API leaves out of a block's list: each transaction's
// gas used and fee (block_results, matched to hashes through the block's raw transactions).
import { bytesToHex } from 'viem'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { block, blockTxs, type ExplorerBlock, type ExplorerTx } from '../api'
import { parseCoins } from '../describe/parts'

const TM = ENDPOINTS.tm.replace(/\/$/, '')
const PAGE = 100
/** A block holds a few hundred at most; past this many the list stops (and says how many it left out). */
const MAX_TXS = 2_000
const TIMEOUT_MS = 20_000

export type BlockView = {
	block: ExplorerBlock
	/** The chain's latest height (Next stays off on the newest block). */
	latest: number
	/** Ms since the block before; undefined for the first block or when it couldn't be read. */
	after?: number
}

export async function loadBlock(height: number, signal: AbortSignal): Promise<BlockView> {
	const [{ block: b, latest }, previous] = await Promise.all([block(height, signal), height > 1 ? block(height - 1, signal).catch(() => undefined) : undefined])
	return { block: b, latest, after: previous ? b.block_unix_timestamp - previous.block.block_unix_timestamp : undefined }
}

/** Every transaction of a block, in the order the API lists them, page after page. */
export async function allBlockTxs(height: number, signal: AbortSignal): Promise<ExplorerTx[]> {
	const out: ExplorerTx[] = []
	for (let skip = 0; skip < MAX_TXS; skip += PAGE) {
		const { items, total } = await blockTxs(height, skip, PAGE, signal)
		out.push(...items)
		if (skip + PAGE >= total || !items.length) break
	}
	return out
}

export type TxCost = { gasUsed: number; gasWanted: number; fee: { denom: string; amount: string }[] }

async function tm<T>(path: string, signal: AbortSignal): Promise<T> {
	const res = await fetch(`${TM}${path}`, { signal: deadline(TIMEOUT_MS, signal) })
	if (!res.ok) throw new Error(`The node answered ${res.status}.`)
	const body = (await res.json()) as { result?: T; error?: { message?: string } }
	if (!body.result) throw new Error(body.error?.message ?? 'The node gave no answer.')
	return body.result
}

/**
 * Each transaction's gas and fee by hash (0x…, lower case), and the block's gas used in all. The node lists results in
 * the block's order without hashes; a transaction's hash is the sha256 of its raw bytes, which /block holds.
 */
export async function blockCosts(height: number, signal: AbortSignal): Promise<{ byHash: Map<string, TxCost>; gasUsed: number }> {
	type Results = { txs_results: { gas_used: string; gas_wanted: string; events?: { type: string; attributes: { key: string; value: string }[] }[] }[] | null }
	type Block = { block: { data: { txs: string[] | null } } }
	const [results, raw] = await Promise.all([tm<Results>(`/block_results?height=${height}`, signal), tm<Block>(`/block?height=${height}`, signal)])
	const hashes = await Promise.all(
		(raw.block.data.txs ?? []).map(async (b64) => {
			const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
			return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
		}),
	)
	const byHash = new Map<string, TxCost>()
	let gasUsed = 0
	;(results.txs_results ?? []).forEach((r, i) => {
		const fee = r.events?.find((e) => e.type === 'tx' && e.attributes.some((a) => a.key === 'fee'))?.attributes.find((a) => a.key === 'fee')?.value
		const cost = { gasUsed: Number(r.gas_used), gasWanted: Number(r.gas_wanted), fee: parseCoins(fee) }
		gasUsed += cost.gasUsed
		if (hashes[i]) byHash.set(hashes[i], cost)
	})
	return { byHash, gasUsed }
}
