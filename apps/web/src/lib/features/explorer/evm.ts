// EVM reads for the explorer: the transaction, its receipt and block time from Injective EVM's JSON-RPC (the source of
// truth), and from Blockscout what a node can't tell (decoded method, contract names, token transfers). Blockscout is
// best effort: it lags a few seconds behind the chain, limits each IP to 300 requests a minute, and is sometimes down for
// days: then it isn't asked again for a minute, so every page stops waiting on it at once. It counts only while it says
// it has read the whole chain: after such an outage it can come back empty.
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { getAddress, type Hex } from 'viem'

const BLOCKSCOUT_API = 'https://blockscout.injective.network/api/v2'
const TIMEOUT_MS = 20_000
const BLOCKSCOUT_TIMEOUT_MS = 8_000
/** How long Blockscout isn't asked again after it failed. */
const BLOCKSCOUT_PAUSE_MS = 60_000
/** How long its word about its own index holds, whole or not: filling one takes days. */
const BLOCKSCOUT_INDEX_MS = 10 * 60_000

/** Several JSON-RPC calls in one batch request; the results in the same order. Throws the first error. */
export async function rpc(calls: [method: string, params: unknown[]][], signal?: AbortSignal): Promise<unknown[]> {
	const res = await fetch(ENDPOINTS.evmRpc, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: '2.0', id, method, params }))),
		signal: deadline(TIMEOUT_MS, signal),
	})
	const body = (await res.json().catch(() => undefined)) as { id: number; result?: unknown; error?: { message?: string } }[] | undefined
	if (!res.ok || !Array.isArray(body)) throw new Error(`Injective EVM RPC answered ${res.status}.`)
	// A batch's answers may come in any order: match them by id.
	return calls.map((_, id) => {
		const answer = body.find((a) => a.id === id)
		if (!answer || answer.error) throw new Error(answer?.error?.message ?? 'Injective EVM RPC gave no answer.')
		return answer.result
	})
}

export type RpcTx = {
	hash: Hex
	blockNumber: Hex | null
	transactionIndex: Hex | null
	from: Hex
	to: Hex | null
	value: Hex
	gas: Hex
	input: Hex
	nonce: Hex
	type?: Hex
	gasPrice?: Hex
	maxFeePerGas?: Hex
}
/** An event log as a receipt lists it. */
export type RpcLog = { address: Hex; topics: Hex[]; data: Hex; logIndex: Hex }
export type RpcReceipt = { status: Hex; gasUsed: Hex; contractAddress: Hex | null; logs?: RpcLog[] }

export type EvmTx = {
	hash: Hex
	from: Hex
	/** null for a contract creation. */
	to: Hex | null
	value: bigint
	gasLimit: bigint
	input: Hex
	nonce: number
	/** 0 legacy, 1 EIP-2930, 2 EIP-1559, 4 EIP-7702 (see txTypeName). */
	type: number
	/** What it offers per unit of gas, and pays (see feePaid): EIP-1559's maxFeePerGas, or a legacy gasPrice. */
	gasPrice: bigint
	/** Unset while the transaction is pending. */
	blockNumber?: number
	/** Its index among the block's EVM transactions (0-based); unset while pending. */
	position?: number
	/** Block time in ms. */
	time?: number
	/** Unset while pending. */
	receipt?: { success: boolean; gasUsed: bigint; contractAddress: Hex | null; logs: RpcLog[] }
}

/**
 * What a mined transaction cost its sender, in wei: Injective charges the whole gas limit at the price offered and
 * refunds nothing. Ethereum's formula (gas used × effective price), which receipts and Blockscout go by, comes out too
 * low here: 25 senders' balances before and after their transactions say so (2026-12-24).
 */
export const feePaid = (gasLimit: bigint | string, gasPrice: bigint | string) => BigInt(gasLimit) * BigInt(gasPrice)

/** An EVM transaction by hash, with its receipt and block time; undefined when the node doesn't know it. */
export async function evmTx(hash: string, signal?: AbortSignal): Promise<EvmTx | undefined> {
	const [tx, receipt] = (await rpc(
		[
			['eth_getTransactionByHash', [hash]],
			['eth_getTransactionReceipt', [hash]],
		],
		signal,
	)) as [RpcTx | null, RpcReceipt | null]
	if (!tx) return undefined
	const [header] = tx.blockNumber ? ((await rpc([['eth_getBlockByNumber', [tx.blockNumber, false]]], signal)) as [{ timestamp: Hex } | null]) : [null]
	return toEvmTx(tx, receipt, header ? Number(header.timestamp) * 1000 : undefined)
}

/** A node's transaction and receipt (null while pending) as an EvmTx; time is its block's, in ms. */
export function toEvmTx(tx: RpcTx, receipt: RpcReceipt | null, time: number | undefined): EvmTx {
	return {
		hash: tx.hash,
		from: getAddress(tx.from),
		to: tx.to && getAddress(tx.to),
		value: BigInt(tx.value),
		gasLimit: BigInt(tx.gas),
		input: tx.input,
		nonce: Number(tx.nonce),
		type: Number(tx.type ?? '0x0'),
		gasPrice: BigInt(tx.maxFeePerGas ?? tx.gasPrice ?? '0x0'),
		blockNumber: tx.blockNumber ? Number(tx.blockNumber) : undefined,
		position: tx.transactionIndex ? Number(tx.transactionIndex) : undefined,
		time,
		receipt: receipt
			? { success: receipt.status === '0x1', gasUsed: BigInt(receipt.gasUsed), contractAddress: receipt.contractAddress && getAddress(receipt.contractAddress), logs: receipt.logs ?? [] }
			: undefined,
	}
}

/** A call made while a transaction ran, as the node's call tracer gives it: the transaction's own call is the root. */
export type TraceCall = {
	/** CALL, STATICCALL, DELEGATECALL, CREATE, CREATE2, SELFDESTRUCT… */
	type: string
	from: Hex
	to?: Hex
	/** Wei, hex; absent on a static call. */
	value?: Hex
	gas?: Hex
	gasUsed?: Hex
	input?: Hex
	error?: string
	calls?: TraceCall[]
}

/** The calls a mined transaction made, from the node's call tracer (Blockscout's internal transactions, without it). */
export async function evmTrace(hash: string, signal?: AbortSignal): Promise<TraceCall> {
	const [trace] = (await rpc([['debug_traceTransaction', [hash, { tracer: 'callTracer' }]]], signal)) as [TraceCall]
	return trace
}

/** One account's state before and after a transaction, as the node's prestate tracer gives it (only what changed). */
export type AccountState = { balance?: Hex; nonce?: number; code?: Hex; storage?: Record<string, Hex> }
export type StateDiff = { pre: Record<string, AccountState>; post: Record<string, AccountState> }

/** What a mined transaction changed: balances, nonces and storage, account by account. */
export async function evmStateDiff(hash: string, signal?: AbortSignal): Promise<StateDiff> {
	const [diff] = (await rpc([['debug_traceTransaction', [hash, { tracer: 'prestateTracer', tracerConfig: { diffMode: true } }]]], signal)) as [StateDiff]
	return diff
}

const TX_TYPES: Record<number, string> = { 0: 'Legacy', 1: 'EIP-2930', 2: 'EIP-1559', 3: 'EIP-4844', 4: 'EIP-7702' }

/** A transaction type's name: "EIP-1559"; "Type 5" for one this list doesn't know. */
export const txTypeName = (type: number) => TX_TYPES[type] ?? `Type ${type}`

/** True when an EVM address holds contract code. */
export async function hasEvmCode(address: string, signal?: AbortSignal): Promise<boolean> {
	const [code] = (await rpc([['eth_getCode', [address, 'latest']]], signal)) as [Hex]
	return code !== '0x'
}

/** EVM contracts (lower case) Blockscout has no name for: Injective's precompiles hold no code, Choice's isn't verified there. */
export const EVM_NAMES: Record<string, string> = {
	'0x0000000000000000000000000000000000000064': 'Bank precompile',
	'0x0000000000000000000000000000000000000065': 'Exchange precompile',
	'0x0000000000000000000000000000000000000066': 'Staking precompile',
	'0x0000000088827d2d103ee2d9a6b781773ae03ffb': 'wINJ', // features/wrap/winj.ts
	'0x000000000022d473030f116ddee9f6b43ac78ba3': 'Permit2',
	'0xca11bde05977b3631167028862be2a173976ca11': 'Multicall3',
	// Choice (features/swap/choice-vet.ts; docs/research/choice.md, the v2 EVM table).
	'0xa705d0d5f549af25024038dc575e3074b9bd37c9': 'Choice aggregator',
	'0x1671d399aeb7342994ece31787306ecf79f35a33': 'Choice aggregator v1',
	'0xdf242d1937cfaf2f3f5245cfbd5a8f2012cda856': 'Choice universal router',
	'0xe9bc816a9abbf49c47c3540f77650ceaef5b95e0': 'Choice router',
	'0x97bd3c29ad3826bca9f548847f3734b10751841f': 'Choice CL positions',
	'0x71d7f1f1ae268130cfe7c48348343507cb2700ee': 'Choice bin positions',
	'0xb67dd13b30ed21310be170968301ef83827b1cad': 'Choice vault',
	// Meme coins (docs/research/memes.md §1.2 and §2.2).
	'0x1333692eb905823df110762525c26f7489bb9300': 'sprout.fun',
	'0xd948740da926e8908a08414879490d0d8f96d463': 'sprout.fun (older)',
	'0xebf62508f322137ee0986935ee3b4a60a3f0d227': 'sprout.fun (legacy)',
	'0x65dc46ee554a27bc790710f9faee74b427c1c57d': 'sprout.fun treasury',
	'0x6a00c8cb5fb5aaac9c91a2649bd42a26ca3deee1': 'runup.fun',
	'0x28b5a0e9c621a5badaa536219b3a228c8168cf5d': 'Circle CCTP', // $lib/bridge/circle.ts
	'0x81d40f21f12a8f0e3252bccb954d722d4c464b64': 'Circle CCTP',
	'0x0000000000000068f116a894984e2db1123eb395': 'Seaport', // docs/research/nfts.md
}

/** An address as Blockscout tags it inside a transaction. */
export type BsAddress = { hash: Hex; name: string | null; is_contract: boolean; implementations?: { name: string | null }[] }

/** A token as Blockscout describes it (in a token transfer, or from /tokens/<address>). */
export type BsToken = {
	address_hash: Hex
	name: string | null
	symbol: string | null
	/** 'ERC-20', 'ERC-721', 'ERC-1155', 'ERC-404'. */
	type: string
	/** Fungible tokens only. */
	decimals: string | null
}

/** A token with its market data, as /tokens/<address> and the address lists give it. */
export type BsTokenInfo = BsToken & {
	icon_url: string | null
	/** USD per whole token; Blockscout has none for most Injective tokens. */
	exchange_rate: string | null
	holders_count: string | null
	/** Base units; null for most NFT collections. */
	total_supply: string | null
}

export type BsTokenTransfer = {
	log_index: number
	/** 'token_transfer', 'token_minting' (from the zero address), 'token_burning' (to it), 'token_spawning'. */
	type: string
	from: BsAddress
	to: BsAddress
	token: BsToken
	/** ERC-20: value + decimals; ERC-721: token_id; ERC-1155: both. */
	total: { value?: string; decimals?: string | null; token_id?: string } | null
}

/** One decoded argument; `value` is a string for a scalar, an array for an array or a tuple (nested the same way). */
export type BsParam = { name: string; type: string; value: unknown }

export type BsTx = {
	/** The method's name when Blockscout can decode it, else its 4-byte selector (0x…); null for a plain transfer. */
	method: string | null
	/** Absent when the contract isn't verified and the selector isn't a well-known one. */
	decoded_input: { method_call: string; method_id: string; parameters: BsParam[] } | null
	to: BsAddress | null
	/** The contract a creation deployed. */
	created_contract: BsAddress | null
	revert_reason: unknown
	token_transfers: BsTokenTransfer[] | null
	token_transfers_overflow: boolean
}

export type BsAddressInfo = {
	name: string | null
	is_contract: boolean
	is_verified: boolean
	has_token_transfers: boolean
	token: { name: string | null; symbol: string | null; type: string } | null
	implementations?: { name: string | null }[]
}

/** Blockscout answers, but hasn't read the whole chain: what it lists or counts is too little, and doesn't say so. */
export class BlockscoutBehind extends Error {}

/** Until when Blockscout isn't asked (ms), and why. */
let pausedUntil = 0
let pausedFor = new Error('Blockscout is down.')

function pause(ms: number, why: Error): never {
	pausedUntil = Date.now() + ms
	pausedFor = why
	throw why
}

const down = (): never => pause(BLOCKSCOUT_PAUSE_MS, new Error('Blockscout is down.'))

/** Until when its index is taken for whole (ms), and the check under way. */
let wholeUntil = 0
let checking: Promise<void> | undefined

/** Throws unless Blockscout says it has read every block (it came back on 2026-12-26 with an empty index). */
async function checkIndex(): Promise<void> {
	const status = await fetch(`${BLOCKSCOUT_API}/main-page/indexing-status`, { signal: deadline(BLOCKSCOUT_TIMEOUT_MS) })
		.then((res) => (res.ok ? (res.json() as Promise<{ finished_indexing_blocks?: boolean }>) : undefined))
		.catch(() => undefined)
	if (!status) return down()
	if (!status.finished_indexing_blocks) pause(BLOCKSCOUT_INDEX_MS, new BlockscoutBehind('Blockscout hasn’t read the whole chain yet.'))
	wholeUntil = Date.now() + BLOCKSCOUT_INDEX_MS
}

/**
 * GET on Blockscout; undefined when it doesn't know the object (its 404), an error when it is down or behind
 * (BlockscoutBehind). A failure (time limit, network, 5xx, the load balancer's plain-text 404, an answer that isn't
 * JSON) pauses it for a minute, an index that isn't whole for ten: until then every call throws at once. A 429 throws
 * too, but it is up: keep asking.
 */
export async function blockscout<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
	if (Date.now() < pausedUntil) throw pausedFor
	// Both at once: while all is well, no page waits for the check.
	const check = Date.now() < wholeUntil ? undefined : (checking ??= checkIndex().finally(() => (checking = undefined)))
	const [answer] = await Promise.all([ask<T>(path, signal), check])
	return answer
}

async function ask<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
	let res: Response
	try {
		res = await fetch(BLOCKSCOUT_API + path, { signal: deadline(BLOCKSCOUT_TIMEOUT_MS, signal) })
	} catch (err) {
		// The caller gave up (another page): that says nothing about Blockscout.
		if (signal?.aborted) throw err
		return down()
	}
	// Its own 404 is JSON; a plain-text one comes from the load balancer in front of it, with Blockscout down.
	if (res.status === 404 && (res.headers.get('content-type') ?? '').includes('json')) return undefined
	if (res.status === 404 || res.status >= 500) return down()
	if (!res.ok) throw new Error(`Blockscout answered ${res.status}.`)
	try {
		return (await res.json()) as T
	} catch (err) {
		if (signal?.aborted) throw err
		return down()
	}
}

/** One page of a Blockscout list, and the cursor for the next (undefined on the last page). */
export type BsPage<T> = { items: T[]; next?: BsCursor }
/** Blockscout's `next_page_params`: sent back as query parameters to get the following page. */
export type BsCursor = Record<string, string | number | null>

/**
 * A page of a Blockscout list (`path` may carry its own query, like `?type=ERC-20`): the first page without `cursor`,
 * then the next one with the cursor the previous page returned. A 404 reads as an empty list.
 */
export async function blockscoutPage<T>(path: string, cursor?: BsCursor, signal?: AbortSignal): Promise<BsPage<T>> {
	const query = new URLSearchParams()
	for (const [key, value] of Object.entries(cursor ?? {})) if (value !== null) query.set(key, String(value))
	const joined = query.size ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path
	const body = await blockscout<{ items: T[]; next_page_params: BsCursor | null }>(joined, signal)
	return { items: body?.items ?? [], next: body?.next_page_params ?? undefined }
}

export const blockscoutTx = (hash: string, signal?: AbortSignal) => blockscout<BsTx>(`/transactions/${hash}`, signal)

export const blockscoutAddress = (address: string, signal?: AbortSignal) => blockscout<BsAddressInfo>(`/addresses/${address}`, signal)

/** A token contract's symbol, decimals, standard and market data; undefined when the address isn't a token. */
export const blockscoutToken = (address: string, signal?: AbortSignal) => blockscout<BsTokenInfo>(`/tokens/${address}`, signal)

/**
 * A contract's name as Blockscout knows it: its own, else its implementation's. A proxy verified under its library
 * name ("AdminUpgradeabilityProxy") says nothing: its implementation's name says more.
 */
export function contractName(a: { name: string | null; implementations?: { name: string | null }[] } | null | undefined): string | undefined {
	const own = a?.name || undefined
	const implementation = a?.implementations?.find((i) => i.name)?.name || undefined
	return own && !(implementation && /proxy$/i.test(own)) ? own : implementation
}
