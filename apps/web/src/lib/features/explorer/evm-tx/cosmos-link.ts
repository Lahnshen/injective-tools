// An EVM transaction on Injective is also a Cosmos transaction: one MsgEthereumTx, whose hash differs from the EVM
// hash. Both ways here: the Cosmos transaction an EVM hash belongs to, and the EVM hash a Cosmos message carries.
import { keccak256, type Hex } from 'viem'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { blockTxs, logIndex, type ExplorerTx } from '../api'

const TIMEOUT_MS = 20_000
/** The explorer API's page size for a block's transactions, and how many pages a block scan reads at most. */
const PAGE = 100
const MAX_PAGES = 10

/**
 * The EVM transaction a message carries, when it is a MsgEthereumTx: the hash of its signed bytes (`raw`), else (an older
 * message) the one it names itself or its ethereum_tx event does; a failed transaction has no events.
 */
export function evmHashOf(tx: ExplorerTx, index: number): string | undefined {
	const message = tx.messages?.[index]
	if (!message?.type.endsWith('.MsgEthereumTx')) return
	const raw = message.value.raw
	if (typeof raw === 'string' && /^0x[0-9a-fA-F]+$/.test(raw)) return keccak256(raw as Hex)
	const named = message.value.deprecated_hash ?? message.value.hash
	if (typeof named === 'string' && /^0x[0-9a-fA-F]{64}$/.test(named)) return named
	const event = tx.logs?.find((l) => logIndex(l) === index)?.events?.find((e) => e.type === 'ethereum_tx')
	return event?.attributes?.find((a) => a.key === 'ethereumTxHash')?.value
}

/** The Cosmos transaction an EVM one is: its hash (0x…, lowercase), and its error log when it failed. */
export type CosmosTwin = { hash: string; log: string }

/**
 * The Cosmos transaction of an EVM transaction mined at `height`; undefined when neither source finds it. First the
 * node's index of ethereum_tx events (one small request); a reverted transaction emits none, and the index doesn't reach
 * back to the first months of EVM, so then the block's Cosmos transactions from the explorer API, matched by the
 * message's signed bytes.
 */
export async function cosmosTwin(evmHash: string, height: number, signal?: AbortSignal): Promise<CosmosTwin | undefined> {
	const indexed = await fromIndex(evmHash, signal).catch((err) => {
		if (signal?.aborted) throw err
		return undefined
	})
	return indexed ?? fromBlock(evmHash, height, signal)
}

async function fromIndex(evmHash: string, signal?: AbortSignal): Promise<CosmosTwin | undefined> {
	const query = encodeURIComponent(`"ethereum_tx.ethereumTxHash='${evmHash.toLowerCase()}'"`)
	const res = await fetch(`${ENDPOINTS.tm.replace(/\/$/, '')}/tx_search?query=${query}&per_page=1`, {
		signal: deadline(TIMEOUT_MS, signal),
	})
	if (!res.ok) throw new Error(`Tendermint RPC answered ${res.status}.`)
	const body = (await res.json()) as { result?: { txs?: { hash: string; tx_result?: { code?: number; log?: string } }[] } }
	const found = body.result?.txs?.[0]
	return found && { hash: `0x${found.hash.toLowerCase()}`, log: found.tx_result?.code ? (found.tx_result.log ?? '') : '' }
}

async function fromBlock(evmHash: string, height: number, signal?: AbortSignal): Promise<CosmosTwin | undefined> {
	const wanted = evmHash.toLowerCase()
	for (let page = 0; page < MAX_PAGES; page++) {
		const { items, total } = await blockTxs(height, page * PAGE, PAGE, signal)
		const found = items.find((tx) => tx.messages?.some((_, i) => evmHashOf(tx, i)?.toLowerCase() === wanted))
		if (found) return { hash: found.hash.toLowerCase(), log: found.code !== 0 ? found.error_log : '' }
		if ((page + 1) * PAGE >= total) return
	}
}
