// The blocks the page shows, from three sources: the node's WebSocket says each new block the moment it's made (height,
// time, proposer), the node's block list how many transactions it held, and the explorer's list, some seconds later, who
// proposed it by name (which the page's validators say sooner). They're merged by height.
import { bytesToHex } from 'viem'
import { bech32Decode } from '$lib/bridge/bech32'
import type { ExplorerBlock } from '../api'

export type LiveBlock = {
	height: number
	/** ms. */
	time: number
	/** The proposer's consensus address, hex upper case (what the WebSocket gives); '' when unknown. */
	proposer: string
	/** Unknown until one of the lists has the block. */
	txs?: number
	moniker?: string
}

/** A NewBlockHeader's header. Its time has nanoseconds, which Date.parse doesn't take everywhere: cut to ms. */
export function fromHeader(header: { height: string; time: string; proposer_address: string }): LiveBlock | undefined {
	const height = Number(header.height)
	const time = Date.parse(header.time.replace(/(\.\d{3})\d*/, '$1'))
	if (!Number.isSafeInteger(height) || height <= 0 || !Number.isFinite(time)) return undefined
	return { height, time, proposer: header.proposer_address.toUpperCase() }
}

/** An entry of the node's block list (/blockchain): a header and the count. */
export function fromMeta(meta: { header: Parameters<typeof fromHeader>[0]; num_txs: string }): LiveBlock | undefined {
	const block = fromHeader(meta.header)
	const txs = Number(meta.num_txs)
	return block && Number.isSafeInteger(txs) && txs >= 0 ? { ...block, txs } : block
}

/** injvalcons1… as the WebSocket writes it: hex, upper case. '' when it isn't one. */
export function consensusHex(valcons: string): string {
	const decoded = bech32Decode(valcons)
	return decoded ? bytesToHex(decoded.bytes).slice(2).toUpperCase() : ''
}

export const fromList = (b: ExplorerBlock): LiveBlock => ({
	height: b.height,
	time: b.block_unix_timestamp,
	proposer: consensusHex(b.proposer),
	txs: b.num_txs,
	moniker: b.moniker || undefined,
})

/**
 * The blocks known and those that came in, merged by height, oldest first, the newest `max` of them. What a source knows
 * fills in what the other didn't (the list's count and name, the socket's time); a block whose proposer has a name in
 * `known` (consensus address → name) or in another block gets it.
 */
export function mergeBlocks(current: LiveBlock[], incoming: LiveBlock[], max: number, known?: ReadonlyMap<string, string>): LiveBlock[] {
	const byHeight = new Map(current.map((b) => [b.height, b]))
	for (const b of incoming) {
		const had = byHeight.get(b.height)
		byHeight.set(b.height, had ? { ...had, ...defined(b), proposer: b.proposer || had.proposer } : b)
	}
	const names = new Map(known)
	for (const b of byHeight.values()) if (b.moniker && b.proposer) names.set(b.proposer, b.moniker)
	return [...byHeight.values()]
		.sort((a, b) => a.height - b.height)
		.slice(-max)
		.map((b) => (b.moniker || !names.has(b.proposer) ? b : { ...b, moniker: names.get(b.proposer) }))
}

/**
 * The newest heights to ask the node's list for, at most `page` of them: up to the last one that has no count yet, or that
 * nobody told of though older ones are known. Undefined when nothing is missing.
 */
export function missingRange(blocks: LiveBlock[], page: number): [min: number, max: number] | undefined {
	if (!blocks.length) return undefined
	const oldest = blocks[0]!.height
	const counted = new Set(blocks.filter((b) => b.txs !== undefined).map((b) => b.height))
	let max = blocks.at(-1)!.height
	while (max >= oldest && counted.has(max)) max--
	return max < oldest ? undefined : [Math.max(oldest, max - page + 1), max]
}

/** The fields that are set: an incoming block without a count doesn't erase the one known. */
const defined = (b: LiveBlock) => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as Partial<LiveBlock>

/** Seconds between blocks over the last `count` of them (oldest first); undefined under two. */
export function blockTime(blocks: LiveBlock[], count = 100): number | undefined {
	const last = blocks.slice(-count)
	if (last.length < 2) return undefined
	const span = last[last.length - 1].time - last[0].time
	return span > 0 ? span / 1000 / (last.length - 1) : undefined
}

/** The most transactions in one second of the last minute before `now`, over the blocks whose counts are known. */
export function peakPerSecond(blocks: LiveBlock[], now: number): number | undefined {
	const seconds = new Map<number, number>()
	for (const b of blocks) {
		if (b.txs === undefined || b.time <= now - 60_000) continue
		const second = Math.floor(b.time / 1000)
		seconds.set(second, (seconds.get(second) ?? 0) + b.txs)
	}
	return seconds.size ? Math.max(...seconds.values()) : undefined
}
