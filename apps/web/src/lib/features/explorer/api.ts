// Reads for the in-app explorer, straight from the browser: the Injective indexer's explorer API (blocks and Cosmos
// transactions) and the LCD (balances, contracts, validators). EVM reads are in evm.ts.
import { deadline } from '$lib/deadline'
import { ENDPOINTS, INJ_DENOM } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import type { Move } from './flow'

const EXPLORER = `${ENDPOINTS.indexer.replace(/\/$/, '')}/api/explorer/v1`
const TIMEOUT_MS = 20_000

export type Coin = { denom: string; amount: string }
export type ExplorerMessage = { type: string; value: Record<string, unknown> }
export type ExplorerEvent = { type: string; attributes?: { key: string; value: string }[] }
export type ExplorerLog = { msg_index?: string; events?: ExplorerEvent[] }

/** The message a log belongs to. Logs before SDK 0.50 leave msg_index out for the first message (a protobuf zero). */
export const logIndex = (log: ExplorerLog) => Number(log.msg_index) || 0

/** A Cosmos transaction as the explorer API lists it. A failed one has no logs. */
export type ExplorerTx = {
	hash: string
	block_number: number
	block_unix_timestamp: number
	code: number
	error_log: string
	memo: string
	messages: ExplorerMessage[] | null
	logs?: ExplorerLog[] | null
	/** None for an EVM transaction. */
	signatures?: { address: string }[] | null
	/** Missing from a block's list. */
	gas_fee?: { amount: Coin[] | null; payer: string; granter: string }
	/** Its token moves, when they were read with it (an EVM contract's list, from the node); else they're in its logs. */
	moves?: Move[]
}

/** One transaction in full: also its gas. */
export type ExplorerTxDetail = ExplorerTx & { gas_wanted: number; gas_used: number }

/** Who signed: an EVM transaction has no Cosmos signature, so its fee payer. [] when the list doesn't say. */
export const signersOf = (tx: ExplorerTx): string[] => [...new Set(tx.signatures?.length ? tx.signatures.map((s) => s.address) : tx.gas_fee?.payer ? [tx.gas_fee.payer] : [])]

export type ExplorerBlock = {
	height: number
	proposer: string
	moniker: string
	block_hash: string
	num_txs: number
	block_unix_timestamp: number
}

/**
 * A page of a list and how many there are in all (Infinity: unknown, more to look through). since: how far back a list
 * that looks back through time has looked (ms).
 */
export type Page<T> = { items: T[]; total: number; since?: number }
type Paged<T> = { paging?: { total: number }; data?: T[] | null }

/** The explorer has no such transaction, block or address (404), or the hash or number is malformed (400). */
export class NotFound extends Error {}

async function explorer<T>(path: string, signal?: AbortSignal): Promise<T> {
	const res = await fetch(EXPLORER + path, { signal: deadline(TIMEOUT_MS, signal) })
	const body = (await res.json().catch(() => undefined)) as (T & { message?: string }) | undefined
	if (res.status === 404 || res.status === 400) throw new NotFound(body?.message ?? 'Not found.')
	if (!res.ok || body === undefined) throw new Error(body?.message ?? `The explorer API answered ${res.status}.`)
	return body
}

const page = <T>(body: Paged<T>): Page<T> => ({ items: body.data ?? [], total: body.paging?.total ?? 0 })

/** The newest blocks, or the newest up to the height `before`; at most 100 a request (this list ignores `skip`). */
export const latestBlocks = async (limit: number, signal?: AbortSignal, before?: number) =>
	(await explorer<Paged<ExplorerBlock>>(`/blocks?limit=${limit}${before ? `&before=${before}` : ''}`, signal)).data ?? []

/** A Cosmos transaction by its 0x… hash; NotFound when the explorer doesn't have it (an EVM hash, say). */
export const cosmosTx = async (hash: string, signal?: AbortSignal) => (await explorer<{ data: ExplorerTxDetail }>(`/txs/${hash}`, signal)).data

/**
 * One block, and the chain's latest height. /blocks/<height> embeds every transaction in full (MBs for a busy block),
 * so the header comes from the list, bounded to that one height (before and after are inclusive); its paging total is
 * the latest height.
 */
export async function block(height: number, signal?: AbortSignal): Promise<{ block: ExplorerBlock; latest: number }> {
	const body = await explorer<Paged<ExplorerBlock>>(`/blocks?before=${height}&after=${height}&limit=1`, signal)
	const found = body.data?.[0]
	if (!found) throw new NotFound('No such block.')
	return { block: found, latest: body.paging?.total ?? 0 }
}

/** A block's transactions, a page at a time (the same inclusive bounds on the transaction list). */
export const blockTxs = async (height: number, skip: number, limit: number, signal?: AbortSignal) =>
	page(await explorer<Paged<ExplorerTx>>(`/txs?before=${height}&after=${height}&limit=${limit}&skip=${skip}`, signal))

/** An account's (or a 20-byte contract's) transactions, newest first. The API takes only 20-byte inj1… addresses. */
export const accountTxs = async (address: string, skip: number, limit: number, signal?: AbortSignal) =>
	page(await explorer<Paged<ExplorerTx>>(`/accountTxs/${address}?limit=${limit}&skip=${skip}`, signal))

/** An address's INJ balance (base units). Injective EVM's native balance is this same bank balance. */
export async function injBalance(address: string, signal?: AbortSignal): Promise<string> {
	const { balance } = await lcd<{ balance?: Coin }>(`/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=${INJ_DENOM}`, { signal })
	return balance?.amount ?? '0'
}

export type WasmContract = { code_id: string; label: string; admin: string; creator: string }

/** The CosmWasm contract at an address, or undefined when there is none (the node answers "no such contract"). */
export async function wasmContract(address: string, signal?: AbortSignal): Promise<WasmContract | undefined> {
	try {
		return (await lcd<{ contract_info: WasmContract }>(`/cosmwasm/wasm/v1/contract/${address}`, { signal })).contract_info
	} catch (err) {
		if (err instanceof Error && /no such contract/i.test(err.message)) return undefined
		throw err
	}
}

export type Validator = {
	operator_address: string
	jailed: boolean
	status: 'BOND_STATUS_BONDED' | 'BOND_STATUS_UNBONDING' | 'BOND_STATUS_UNBONDED'
	tokens: string
	description: { moniker: string; website?: string }
	commission: { commission_rates: { rate: string } }
}

export const validator = async (operator: string, signal?: AbortSignal) =>
	(await lcd<{ validator: Validator }>(`/cosmos/staking/v1beta1/validators/${operator}`, { signal })).validator
