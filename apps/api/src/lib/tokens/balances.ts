// An account's balances, each part cached 15 s per address (?fresh=1 re-reads them now, see FRESH_MS):
//   - bank: one paginated LCD query;
//   - cw20: the indexer lists the CW20 contracts the address holds (one call), then each one's `balance` is re-read on
//     the LCD (the indexer's amounts can be stale). Asking every CW20 of the registry instead costs ~1.4k LCD queries per
//     address, and the sentry LCD answers 429 after ~1.2k queries a minute from one IP;
//   - evm: plain ERC-20s on Injective EVM (meme coins…), listed by Blockscout and re-read with balanceOf on the EVM RPC
//     (Blockscout can lag). While Blockscout is down or its index isn't whole, the ERC-20s of the registry (the listed
//     ones and every launchpad coin) are asked instead: one nobody lists is missing then. MultiVM (MTS) ERC-20s are left
//     out: their balance is a bank balance, already in `bank`.
import { decodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, hexToString, type Hex } from 'viem'
import { EVM_RPC, INDEXER } from '../../config'
import type { Balance } from '../../types'
import { evmAddressOf, isContractAddress } from '../address'
import { BLOCKSCOUT } from '../blockscout'
import { cached } from '../cache'
import { heldOf, orOnChain } from '../evm-holdings'
import { getJson, lcd, postJson, UpstreamError, wasmQuery } from '../http'
import { erc20TokenPairs } from './chain'
import { CW20_ADAPTER } from './denoms'
import { getPrices } from './prices'
import { getRegistry } from './registry'
import { mapLimit } from './util'

const BALANCES_TTL_MS = 15_000
/**
 * How old a part of a ?fresh=1 answer may be: repeats within it share one re-read. Short, since the node that answered
 * right after a transaction may be a block behind; longer for CW20s, which cost ~150 LCD calls for an address that holds
 * 100 of them: a loop of those would use up the whole server's LCD budget (15/s).
 */
const FRESH_MS = { bank: 1_500, cw20: 5_000, evm: 1_500 }
const DAY = 24 * 60 * 60_000
// The indexer's cw20-balance answers at most 100 contracts (most recently updated first) and has no paging.
const INDEXER_MAX = 100
const CW20_PARALLEL = 6
const BLOCKSCOUT_PAGES = 5
// The EVM RPC runs a batch's calls one after another (~50 ms each, measured), so big batches are split and sent together.
const RPC_BATCH = 25
const RPC_PARALLEL = 4

/**
 * The answer of GET /api/tokens/balances/:address (base units, zero balances left out). `missing` names the parts that
 * couldn't be read (served empty): their tokens aren't zero, just unknown for now.
 */
export type Balances = { bank: Balance[]; cw20: Balance[]; evm: Balance[]; missing?: ('cw20' | 'evm')[] }

async function bankBalances(address: string): Promise<Balance[]> {
	const out: Balance[] = []
	let key: string | undefined
	do {
		const q = new URLSearchParams({ 'pagination.limit': '1000' })
		if (key) q.set('pagination.key', key)
		const page = await lcd<{ balances: Balance[]; pagination?: { next_key?: string | null } | null }>(`/cosmos/bank/v1beta1/balances/${address}?${q}`)
		out.push(...page.balances.filter((b) => b.amount !== '0').map((b) => ({ denom: b.denom, amount: b.amount })))
		key = page.pagination?.next_key ?? undefined
	} while (key)
	return out
}

// --- CW20 ---

/**
 * The CW20s the indexer says `address` holds: contract → amount (zeros included). A failed call serves the last list
 * for this address (up to a day old), else throws.
 */
const indexerCw20s = (address: string) =>
	cached(
		`tokens:cw20list:${address}`,
		0,
		async () => {
			try {
				const url = `${INDEXER}/api/explorer/v1/wasm/${address}/cw20-balance?limit=${INDEXER_MAX}`
				const list = await getJson<{ contract_address: string; balance: string }[]>(url, {}, 5_000)
				return new Map(list.filter((b) => isContractAddress(b.contract_address)).map((b) => [b.contract_address, b.balance]))
			} catch (err) {
				console.warn(`CW20 list of ${address} unavailable:`, err instanceof Error ? err.message : err)
				throw err
			}
		},
		DAY,
	)

/** The verified or priced CW20s of the registry (directly or through their adapter denom): ~50 contracts. */
async function watchList(): Promise<string[]> {
	const [{ tokens, byDenom }, prices] = await Promise.all([getRegistry(), getPrices().catch(() => ({}) as Record<string, number>)])
	const known = (denom: string) => !!byDenom.get(denom)?.verified || denom in prices
	return tokens.filter((t) => t.kind === 'cw20' && t.cw20 && (known(t.denom) || known(`factory/${CW20_ADAPTER}/${t.cw20}`))).map((t) => t.cw20!)
}

/** One CW20 `balance` query, retried after a 429 (1, 2 then 4 s later): the LCD limits queries per IP. */
async function cw20Balance(contract: string, address: string): Promise<string> {
	for (let wait = 1_000; ; wait *= 2) {
		try {
			return (await wasmQuery<{ balance: string }>(contract, { balance: { address } }, 5_000)).balance
		} catch (err) {
			if (wait > 4_000 || !(err instanceof UpstreamError && / 429\b/.test(err.message))) throw err
			await Bun.sleep(wait)
		}
	}
}

/**
 * The indexer's CW20s, re-read on the LCD (6 in flight); a failed read keeps the indexer's amount. The watch list is
 * added only when the indexer's list may be incomplete: none at all, or a full one (100). On 94 holders of the watch
 * list's CW20s with shorter lists, the indexer's list missed none.
 */
async function cw20Balances(address: string): Promise<Balance[]> {
	const listed = await indexerCw20s(address).catch(() => undefined)
	const contracts = new Set(listed?.keys())
	if (!listed || listed.size >= INDEXER_MAX) for (const c of await watchList()) contracts.add(c)
	const amounts = await mapLimit([...contracts], CW20_PARALLEL, async (contract) => ({
		denom: `cw20:${contract}`,
		amount: await cw20Balance(contract, address).catch(() => listed?.get(contract) ?? '0'),
	}))
	return amounts.filter((b) => b.amount !== '0')
}

// --- ERC-20 on Injective EVM ---

type EthCall = { to: Hex; data: Hex }
type RpcAnswer = { id: number; result?: Hex; error?: { message: string } }

/** One JSON-RPC batch of eth_calls; the answers in the calls' order. */
async function ethCallBatch(calls: EthCall[]): Promise<(RpcAnswer | undefined)[]> {
	const body = calls.map((call, id) => ({ jsonrpc: '2.0', id, method: 'eth_call', params: [call, 'latest'] }))
	const byId = new Map((await postJson<RpcAnswer[]>(EVM_RPC, body, {}, 8_000)).map((r) => [r.id, r]))
	return calls.map((_, id) => byId.get(id))
}

/**
 * eth_call on the EVM RPC for each call, in JSON-RPC batches of 25 (4 in flight). Calls that failed are sent once more
 * (about one batch in ten has a call answered "header not found" by a lagging node). Undefined where a call still
 * failed or returned nothing.
 */
export async function ethCalls(calls: EthCall[]): Promise<(Hex | undefined)[]> {
	const batches: EthCall[][] = []
	for (let i = 0; i < calls.length; i += RPC_BATCH) batches.push(calls.slice(i, i + RPC_BATCH))
	const answers = await mapLimit(batches, RPC_PARALLEL, async (batch) => {
		try {
			const answers = await ethCallBatch(batch)
			const failed = batch.flatMap((_, i) => (answers[i]?.result === undefined ? [i] : []))
			if (failed.length) {
				const again = await ethCallBatch(failed.map((i) => batch[i])).catch(() => [])
				again.forEach((answer, j) => (answers[failed[j]] = answer))
			}
			return answers.map((a) => (a?.result && a.result !== '0x' ? a.result : undefined))
		} catch (err) {
			console.warn('EVM RPC batch failed:', err instanceof Error ? err.message : err)
			return batch.map(() => undefined)
		}
	})
	return answers.flat()
}

/** A string an ERC-20 returns (name, symbol): ABI string, or bytes32 for old tokens. */
export function evmText(hex: Hex | undefined): string | undefined {
	if (!hex) return undefined
	try {
		return decodeAbiParameters([{ type: 'string' }], hex)[0].trim()
	} catch {
		return hexToString(hex.slice(0, 66) as Hex).replace(/\0/g, '').trim()
	}
}

/** The ERC-20 addresses of MultiVM tokens (the erc20 module's pairs, any bank denom), lower case. Cached 10 min. */
const mtsErc20s = () =>
	cached('tokens:mts-erc20s', 10 * 60_000, async () => new Set([...(await erc20TokenPairs()).values()].map((a) => a.toLowerCase())), DAY)

type BlockscoutTokens = {
	items: { token: { address_hash: string; type: string }; value: string }[]
	next_page_params: Record<string, string | number | null> | null
}

/** The ERC-20s Blockscout says `owner` holds: address → amount (can lag). At most 5 pages of 50. */
async function blockscoutErc20s(owner: Hex): Promise<Map<Hex, string>> {
	const out = new Map<Hex, string>()
	const query = new URLSearchParams({ type: 'ERC-20' })
	for (let page = 0; page < BLOCKSCOUT_PAGES; page++) {
		const res = await getJson<BlockscoutTokens>(`${BLOCKSCOUT}/api/v2/addresses/${owner}/tokens?${query}`, {}, 5_000)
		for (const item of res.items) if (item.token.type === 'ERC-20') out.set(getAddress(item.token.address_hash), item.value)
		if (!res.next_page_params) break
		for (const [k, v] of Object.entries(res.next_page_params)) if (v !== null) query.set(k, String(v))
	}
	return out
}

/** The registry's plain ERC-20s that `owner` holds, read on chain: address → amount. */
async function knownErc20s(owner: Hex): Promise<Map<Hex, string>> {
	const { tokens } = await getRegistry()
	const held = await heldOf(owner, tokens.filter((t) => t.denom.startsWith('erc20:')).map((t) => t.denom.slice(6) as Hex))
	return new Map([...held].map(([token, amount]) => [getAddress(token), amount.toString()]))
}

/**
 * Plain ERC-20 balances: Blockscout's list minus MultiVM tokens (an erc20 pair, or an erc20: denom in `bank`, like
 * wINJ which has no pair), re-read with balanceOf (Blockscout's amount where the call fails). Denom 'erc20:<EIP-55>'.
 */
async function evmBalances(address: string, bank: Promise<Balance[]>): Promise<Balance[]> {
	const owner = evmAddressOf(address)
	if (!owner) throw new Error(`${address} is not an account address`)
	const [listed, mts, bankList] = await Promise.all([orOnChain(() => blockscoutErc20s(owner), () => knownErc20s(owner)), mtsErc20s(), bank])
	const inBank = new Set(bankList.filter((b) => b.denom.startsWith('erc20:')).map((b) => b.denom.slice(6).toLowerCase()))
	const plain = [...listed.keys()].filter((t) => !mts.has(t.toLowerCase()) && !inBank.has(t.toLowerCase()))
	const data = encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [owner] })
	const results = await ethCalls(plain.map((to) => ({ to, data })))
	return plain
		.map((token, i) => ({ denom: `erc20:${token}`, amount: results[i] ? BigInt(results[i]).toString() : listed.get(token)! }))
		.filter((b) => b.amount !== '0')
}

/**
 * The bank part alone (INJ, USDC, all but CW20s and plain ERC-20s), the others said to be missing: one query, where those
 * are read one by one. It is the same cached read as getBalances()', so asking for both at once costs nothing more.
 */
export async function getBankBalances(address: string): Promise<Balances> {
	const bank = await cached(`tokens:bank:${address}`, BALANCES_TTL_MS, () => bankBalances(address), 60_000)
	return { bank, cw20: [], evm: [], missing: ['cw20', 'evm'] }
}

/**
 * Bank, CW20 and plain ERC-20 balances of `address`, each cached 15 s, or read now with `fresh` (after a tx).
 * A failed CW20 or ERC-20 read serves its last answer (up to a minute old), else an empty list named in `missing`: only
 * a bank failure fails.
 */
export async function getBalances(address: string, fresh = false): Promise<Balances> {
	const part = (name: 'bank' | 'cw20' | 'evm', read: () => Promise<Balance[]>) => {
		const balances = (ttl: number) => cached(`tokens:${name}:${address}`, ttl, read, 60_000)
		// Only fresh reads count towards FRESH_MS: the first one after a tx reads even when a plain one just filled the cache.
		return fresh ? cached(`tokens:${name}-fresh:${address}`, FRESH_MS[name], () => balances(0), 0) : balances(BALANCES_TTL_MS)
	}
	const missing: ('cw20' | 'evm')[] = []
	const orNone = (name: 'cw20' | 'evm') => (err: unknown) => {
		console.warn(`${name} balances of ${address} unavailable:`, err instanceof Error ? err.message : err)
		missing.push(name)
		return [] as Balance[]
	}
	const bank = part('bank', () => bankBalances(address))
	const [bankList, cw20, evm] = await Promise.all([
		bank,
		part('cw20', () => cw20Balances(address)).catch(orNone('cw20')),
		part('evm', () => evmBalances(address, bank)).catch(orNone('evm')),
	])
	return { bank: bankList, cw20, evm, ...(missing.length && { missing }) }
}
