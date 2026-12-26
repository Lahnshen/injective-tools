// Where approvals are found: the events of the account's own EVM transactions (the indexer keeps every one, with its
// logs), and Blockscout's log search when it answers, which also reaches approvals older than the scan.
import type { Hex } from 'viem'
import { INDEXER } from '../../config'
import { BLOCKSCOUT, hasWholeChain } from '../blockscout'
import { getJson } from '../http'
import { candidateKey, candidateOf, TOPICS, transferredToken, type Candidate } from './events'
import { evmLogsOf, type EvmLog } from './protobuf'

const PAGE = 100
const MAX_PAGES = 20
const BLOCKSCOUT_MS = 4_000

export type Found = Candidate & { lastTx?: { hash: string; time: number } }

export type Scan = {
	/** The rights the events name, newest transaction first, one per candidateKey. */
	found: Map<string, Found>
	/** ERC-20s the account sent or received in the scanned transactions. */
	tokens: Set<Hex>
	txs: number
	complete: boolean
}

type AccountTxs = { paging: { total: number }; data: { data?: string; block_unix_timestamp: number }[] | null }

/** Adds what one transaction's logs say to the scan; the first (newest) transaction to set a right names it. */
function take(scan: Scan, logs: EvmLog[], owner: Hex, lastTx?: Found['lastTx']) {
	for (const log of logs) {
		const candidate = candidateOf(log, owner)
		if (candidate) {
			const key = candidateKey(candidate)
			if (!scan.found.has(key)) scan.found.set(key, { ...candidate, lastTx })
		}
		const token = transferredToken(log, owner)
		if (token) scan.tokens.add(token)
	}
}

/** The account's EVM transactions, 100 a page, one page after another, at most 2,000. */
export async function scanTxs(inj: string, owner: Hex): Promise<Scan> {
	const scan: Scan = { found: new Map(), tokens: new Set(), txs: 0, complete: false }
	for (let page = 0; page < MAX_PAGES; page++) {
		const url = `${INDEXER}/api/explorer/v1/accountTxs/${inj}?limit=${PAGE}&skip=${page * PAGE}&module=evm`
		const res = await getJson<AccountTxs>(url, {}, 15_000)
		const items = res.data ?? []
		for (const item of items) {
			if (!item.data) continue
			try {
				for (const tx of evmLogsOf(item.data)) take(scan, tx.logs, owner, tx.hash ? { hash: tx.hash, time: item.block_unix_timestamp } : undefined)
			} catch {
				// One transaction the reader can't decode costs its own events, not the scan.
			}
		}
		scan.txs += items.length
		if (items.length < PAGE || scan.txs >= res.paging.total) {
			scan.complete = true
			break
		}
	}
	return scan
}

type BlockscoutLog = { address: string; topics: (string | null)[]; data: string; transactionHash: string; timeStamp: string }

/**
 * The approvals Blockscout's log search finds for `owner` (ERC-20 and ERC-721 Approval, ApprovalForAll, Permit2's
 * Approval: each has the owner as its first topic). Undefined when it doesn't answer within 4 s, or hasn't read the whole
 * chain: it then knows none the scan doesn't.
 */
export async function blockscoutApprovals(owner: Hex): Promise<Map<string, Found> | undefined> {
	if (!(await hasWholeChain())) return undefined
	const ownerTopic = `0x${owner.slice(2).toLowerCase().padStart(64, '0')}`
	// One try, no retries (getJson would try three times): the answer is a bonus, and the page waits for it.
	const signal = AbortSignal.timeout(BLOCKSCOUT_MS)
	const search = async (topic0: string) => {
		const url = `${BLOCKSCOUT}/api?module=logs&action=getLogs&fromBlock=0&toBlock=latest&topic0=${topic0}&topic1=${ownerTopic}&topic0_1_opr=and`
		const res = await fetch(url, { signal, headers: { accept: 'application/json' } })
		if (!res.ok) throw new Error(`Blockscout answered ${res.status}`)
		return (await res.json()) as { result?: BlockscoutLog[] | string }
	}
	try {
		const answers = await Promise.all([TOPICS.approval, TOPICS.approvalForAll, TOPICS.permit2Approval].map(search))
		const found = new Map<string, Found>()
		// Oldest first in Blockscout's answer: a later log for the same right replaces the earlier one.
		for (const answer of answers) {
			if (!Array.isArray(answer.result)) continue
			for (const l of answer.result) {
				const candidate = candidateOf({ address: l.address, topics: l.topics.filter((t): t is string => !!t), data: l.data as Hex }, owner)
				if (candidate) found.set(candidateKey(candidate), { ...candidate, lastTx: { hash: l.transactionHash, time: Number(l.timeStamp) * 1000 } })
			}
		}
		return found
	} catch {
		return undefined
	}
}
