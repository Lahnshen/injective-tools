// An EVM contract's transactions, read from the node's logs: the indexer lists none for an EVM contract, and Blockscout
// may be down. Going back from the head in windows of 9,900 blocks (the node's eth_getLogs spans at most 10,000), four
// requests at once (one window a request: several in one batch time out at the gateway), until there are 20 transactions
// not given yet, or 24 windows (about a day and a half) were read, or there is something to show and it took long enough;
// the next call goes on from there. A router logs nothing itself, so the latest calls to the contract come along, from the
// node's index of transactions (a few days of them). What neither has: a failed call, and an older one that logged nothing.
import { getAddress, type Hex } from 'viem'
import { deadline } from '$lib/deadline'
import { firstOf } from '$lib/first-of'
import { ENDPOINTS } from '$lib/injective/config'
import type { ExplorerTx, Page } from '../api'
import { rpc, toEvmTx, type RpcReceipt, type RpcTx } from '../evm'
import { evmMoves } from '../tx/data'

/** Injective's EVM went live about here: no logs below it. */
export const EVM_START = 138_000_000
export const WINDOW = 9_900
const AT_ONCE = 4
const MAX_WINDOWS = 24
const WANT = 20
/** How long one call looks for a full page when it has something to show already. */
const LOOK_MS = 2_500
/** Of the nodes behind the address some answer in a quarter of a second and some in ten: one this slow is asked again. */
const SLOW_MS = 2_000

/** A log as eth_getLogs gives it: only what finds its transaction. */
export type FoundLog = { transactionHash: Hex; blockNumber: Hex; transactionIndex: Hex }
/** A transaction found in the logs, not read yet. */
export type Found = { hash: Hex; block: number }

/** The next `count` windows going back from `top` (inclusive), newest first, none below `floor`: [from, to] each. */
export function nextWindows(top: number, count: number, floor = EVM_START): [from: number, to: number][] {
	const windows: [number, number][] = []
	for (let to = top; windows.length < count && to >= floor; to -= WINDOW) windows.push([Math.max(floor, to - WINDOW + 1), to])
	return windows
}

/** The transactions of these logs not in `seen`, newest first, one per hash (a hash's logs are all in one block). */
export function newHashes(logs: FoundLog[], seen: ReadonlySet<string>): Found[] {
	const found = new Map<string, Found & { index: number }>()
	for (const log of logs) {
		const hash = log.transactionHash.toLowerCase() as Hex
		if (seen.has(hash) || found.has(hash)) continue
		found.set(hash, { hash, block: Number(log.blockNumber), index: Number(log.transactionIndex) })
	}
	return [...found.values()].sort((a, b) => b.block - a.block || b.index - a.index).map(({ hash, block }) => ({ hash, block }))
}

/**
 * A node's transaction and receipt as the explorer lists a transaction, so the list can say it in words: an
 * MsgEthereumTx in the form from before `raw` (describe/injective-evm.ts reads it), with its moves read along. time: ms.
 */
export function contractTx(tx: RpcTx, receipt: RpcReceipt, time: number): ExplorerTx {
	const evm = toEvmTx(tx, receipt, time)
	const data = { to: evm.to ?? '', value: evm.value.toString(), data: evm.input, nonce: String(evm.nonce) }
	return {
		hash: evm.hash,
		block_number: evm.blockNumber ?? 0,
		block_unix_timestamp: time,
		code: evm.receipt?.success ? 0 : 1,
		error_log: '',
		memo: '',
		messages: [{ type: '/injective.evm.v1.MsgEthereumTx', value: { from: evm.from, data } }],
		logs: [],
		moves: evmMoves(evm, undefined),
	}
}

/** What tx_search answers: only what finds an EVM transaction. */
type Indexed = { result?: { txs?: { height: string; tx_result?: { events?: { type: string; attributes?: { key: string; value: string }[] }[] } }[] } }

/** The EVM transactions of the node's answer, newest first. */
export const indexedTxs = (body: Indexed): Found[] =>
	(body.result?.txs ?? []).flatMap((tx) => {
		const event = tx.tx_result?.events?.find((e) => e.type === 'ethereum_tx')
		const hash = event?.attributes?.find((a) => a.key === 'ethereumTxHash')?.value
		return hash ? [{ hash: hash.toLowerCase() as Hex, block: Number(tx.height) }] : []
	})

/** The latest calls to the contract; none when the node doesn't say. */
async function callsTo(contract: Hex, signal: AbortSignal): Promise<Found[]> {
	const query = encodeURIComponent(`"ethereum_tx.recipient='${contract.toLowerCase()}'"`)
	const url = `${ENDPOINTS.tm.replace(/\/$/, '')}/tx_search?query=${query}&per_page=${WANT}&order_by=%22desc%22`
	try {
		const res = await fetch(url, { signal: deadline(5_000, signal) })
		return res.ok ? indexedTxs((await res.json()) as Indexed) : []
	} catch {
		return []
	}
}

const hex = (n: number) => `0x${n.toString(16)}`

/** The node's answers, asked a second time when it fails or is slow: whichever comes first. */
function ask(calls: Parameters<typeof rpc>[0], signal: AbortSignal): Promise<unknown[]> {
	const once = () => rpc(calls, signal)
	return firstOf([once, once], SLOW_MS)
}

/** One window's logs of the contract. */
async function logsOf(address: Hex, [from, to]: [number, number], signal: AbortSignal): Promise<FoundLog[]> {
	return ((await ask([['eth_getLogs', [{ address, fromBlock: hex(from), toBlock: hex(to) }]]], signal)) as [FoundLog[]])[0]
}

/** Block times (ms) by number. */
async function blockTimes(blocks: number[], signal: AbortSignal): Promise<Map<number, number>> {
	const headers = (await ask(
		blocks.map((b) => ['eth_getBlockByNumber', [hex(b), false]]),
		signal,
	)) as ({ timestamp: Hex } | null)[]
	return new Map(blocks.map((b, i) => [b, Number(headers[i]?.timestamp ?? 0) * 1000]))
}

/** A fetch for TxPager (it ignores skip and limit: the list has a cursor of its own) of an EVM contract's transactions. */
export function contractTxs(address: Hex) {
	const contract = getAddress(address)
	/** The next block to read, going back; undefined before the first call. */
	let top: number | undefined
	/** Found and not given yet, newest first. */
	let queue: Found[] = []
	const seen = new Set<string>()
	let given = 0
	/** The node's index, asked once: what it knows has joined the queue. */
	let calls: Promise<void> | undefined
	const enqueue = (found: Found[]) => {
		const fresh = found.filter((f) => !seen.has(f.hash))
		for (const f of fresh) seen.add(f.hash)
		queue = [...queue, ...fresh].sort((a, b) => b.block - a.block)
	}

	return async (_skip: number, _limit: number, signal: AbortSignal): Promise<Page<ExplorerTx>> => {
		const started = Date.now()
		if (top === undefined) {
			// On its own: when the logs fill the page, nobody waits for the index.
			calls = callsTo(contract, signal).then(enqueue)
			top = Number(((await ask([['eth_blockNumber', []]], signal)) as [Hex])[0])
		}
		// A call further back than the logs read so far doesn't count yet: there may be newer ones in between.
		const ready = () => queue.filter((f) => f.block > top!).length
		for (let read = 0; ready() < WANT && read < MAX_WINDOWS && top >= EVM_START; ) {
			if (read && queue.length && Date.now() - started > LOOK_MS) break
			const windows = nextWindows(top, Math.min(AT_ONCE, MAX_WINDOWS - read))
			const logs = windows.map((w) => logsOf(contract, w, signal))
			void Promise.allSettled(logs)
			// Newest first, each as soon as it's there: a page that's full doesn't wait for the others. One that fails twice
			// throws before anything moved on: the next call reads it again.
			for (let i = 0; i < windows.length && ready() < WANT; i++, read++) {
				enqueue(newHashes(await logs[i], seen))
				top = windows[i][0] - 1
			}
			if (ready() < WANT) await calls
		}
		const take = queue.slice(0, WANT)
		const lowest = Math.max(top + 1, EVM_START)
		const [details, times] = await Promise.all([
			take.length ? ask(take.flatMap((f) => [['eth_getTransactionByHash', [f.hash]] as [string, unknown[]], ['eth_getTransactionReceipt', [f.hash]] as [string, unknown[]]]), signal) : [],
			blockTimes([...new Set([...take.map((f) => f.block), lowest])], signal),
		])
		const items: ExplorerTx[] = []
		take.forEach((f, i) => {
			const [tx, receipt] = [details[2 * i] as RpcTx | null, details[2 * i + 1] as RpcReceipt | null]
			if (tx && receipt) items.push(contractTx(tx, receipt, times.get(f.block) ?? 0))
		})
		// Given only once read: a call that failed above gives the same ones next time. (The index may have added some since.)
		queue = queue.filter((f) => !take.includes(f))
		given += items.length
		const done = top < EVM_START && !queue.length
		return { items, total: done ? given : Infinity, since: times.get(lowest) }
	}
}
