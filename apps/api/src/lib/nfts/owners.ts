// Who owns each NFT of the listed EVM collections, without an indexer: Talis721 collections can't list an owner's
// tokens, so this server keeps an index of every token's owner (one ownerOf per token, ~55,000 in all) and follows the
// Transfer logs. The index only proposes: every id it gives is confirmed by ownerOf at the moment it's asked, and an
// account's balanceOf says whether any is missing (docs/research/nfts.md, "Owners without an indexer").
import { erc721Abi, parseAbi, type Hex } from 'viem'
import { UpstreamError } from '../http'
import { readMany, rpcMany, type Call } from '../memes/rpc'
import { readData, writeData } from '../store'
import { registry } from './registry'

/** collection → token id (decimal) → owner; addresses lower-case. */
export type Owners = Map<string, Map<string, string>>
export type Transfer = { collection: string; from: string; to: string; tokenId: string }

const FILE = 'nfts-owners.json'
type OwnersFile = { block: number; collections: Record<string, Record<string, string>> }

const ZERO = '0x0000000000000000000000000000000000000000'
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const talisAbi = parseAbi(['function lastMasterId() view returns (uint256)'])

/** ownerOf per aggregate3: the node refuses answers over 512,000 bytes, and 2,000 owners is just under. */
const SCAN_CHUNK = 2_000
/** Addresses one eth_getLogs filter may hold, and blocks it may span (10,000, with room to spare). */
const LOG_ADDRESSES = 32
const LOG_STEP = 9_900
/** Logs read again before `block`: the nodes behind the RPC are a few blocks apart, and their log index lags. */
const OVERLAP = 20
/** A gap this long (a day of blocks) costs more in logs than a new scan. */
const RESCAN_GAP = 150_000
const FOLLOW_EVERY_MS = 20 * 60_000
/** A follow this recent already holds what a new one would bring. */
const FOLLOW_FRESH_MS = 3_000
/** A collection scanned this recently isn't scanned again because an account's count is off. */
const RESCAN_AFTER_MS = 10 * 60_000
const OWNED_BUDGET_MS = 25_000
const SAVE_GAP_MS = 60_000

/** Token id of the index-th token: index << 32 (the low 32 bits are an edition number, 0 for every token that exists). */
export const tokenIdAt = (index: number): string => (BigInt(index) << 32n).toString()

/**
 * Applies transfers in the order they happened: the last one wins, one to 0x0 removes the token. Collections that aren't
 * indexed are left alone (their scan will see the result). Returns how many tokens ended with another owner than before,
 * so transfers applied twice change nothing the second time.
 */
export function applyTransfers(collections: Owners, transfers: Transfer[]): number {
	const before = new Map<string, string | undefined>()
	for (const t of transfers) {
		const owners = collections.get(t.collection)
		if (!owners) continue
		const key = `${t.collection}:${t.tokenId}`
		if (!before.has(key)) before.set(key, owners.get(t.tokenId))
		if (t.to === ZERO) owners.delete(t.tokenId)
		else owners.set(t.tokenId, t.to)
	}
	let changed = 0
	for (const [key, was] of before) {
		const [collection, tokenId] = key.split(':')
		if (collections.get(collection!)!.get(tokenId!) !== was) changed++
	}
	return changed
}

// ---------- the index ----------

/** `block`: every transfer up to it has been applied (0 until the first scan notes the head). */
const state = { block: 0, collections: new Map() as Owners }
let loaded: Promise<void> | undefined

const load = () =>
	(loaded ??= readData<OwnersFile>(FILE).then((file) => {
		if (!file) return
		state.block = file.block
		state.collections = new Map(Object.entries(file.collections).map(([c, owners]) => [c, new Map(Object.entries(owners))]))
	}))

let savedAt = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined

function save() {
	clearTimeout(saveTimer)
	saveTimer = undefined
	savedAt = Date.now()
	const collections: OwnersFile['collections'] = {}
	for (const [c, owners] of state.collections) collections[c] = Object.fromEntries(owners)
	void writeData(FILE, { block: state.block, collections } satisfies OwnersFile)
}

/** Saves after a change, at most once a minute (the file is a few MB). */
function changed() {
	if (saveTimer) return
	saveTimer = setTimeout(save, Math.max(0, savedAt + SAVE_GAP_MS - Date.now()))
}

const scans = new Map<string, Promise<void>>()
const scannedAt = new Map<string, number>()
const head = async () => Number(BigInt((await rpcMany<Hex>([{ method: 'eth_blockNumber', params: [] }])).map(fail)[0]!))

/** A call's result, or the error it came back with, thrown. */
function fail<T>(r: T | Error): T {
	if (r instanceof Error) throw new UpstreamError(`EVM RPC: ${r.message}`)
	return r
}

/**
 * Every owner of one collection, read with ownerOf for each index up to lastMasterId(), 2,000 per call, one call at a
 * time. A token whose ownerOf reverted isn't minted (or was burnt); a call that failed throws (`strict`), so it's never
 * taken for that.
 */
function scan(collection: string, background: boolean): Promise<void> {
	let running = scans.get(collection)
	if (running) return running
	running = (async () => {
		if (!state.block) state.block = await head()
		const opts = { background, strict: true }
		const [last] = await readMany([{ to: collection as Hex, abi: talisAbi, functionName: 'lastMasterId' }], opts)
		if (typeof last !== 'bigint') throw new UpstreamError(`${collection} has no lastMasterId()`)
		const owners = new Map<string, string>()
		for (let from = 0; from <= Number(last); from += SCAN_CHUNK) {
			const ids = Array.from({ length: Math.min(SCAN_CHUNK, Number(last) - from + 1) }, (_, i) => tokenIdAt(from + i))
			const calls: Call[] = ids.map((id) => ({ to: collection as Hex, abi: erc721Abi, functionName: 'ownerOf', args: [BigInt(id)] }))
			const found = await readMany(calls, { ...opts, perMulticall: SCAN_CHUNK })
			ids.forEach((id, i) => typeof found[i] === 'string' && owners.set(id, (found[i] as string).toLowerCase()))
		}
		state.collections.set(collection, owners)
		scannedAt.set(collection, Date.now())
		changed()
	})().finally(() => scans.delete(collection))
	scans.set(collection, running)
	return running
}

type Log = { address: string; topics: string[]; blockNumber: Hex; logIndex: Hex }

const hex = (n: number) => `0x${n.toString(16)}`
const logsReq = (addresses: string[], fromBlock: number, toBlock: number | 'latest') => ({
	method: 'eth_getLogs',
	params: [{ address: addresses, topics: [TRANSFER_TOPIC], fromBlock: hex(fromBlock), toBlock: toBlock === 'latest' ? toBlock : hex(toBlock) }],
})

/** The transfers in some eth_getLogs answers, in the order they happened. */
function transfersIn(answers: unknown[]): Transfer[] {
	const logs = answers.flatMap((a) => fail(a as Log[] | Error)).filter((l) => l.topics.length === 4)
	logs.sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)))
	const address = (topic: string) => `0x${topic.slice(26)}`.toLowerCase()
	return logs.map((l) => ({ collection: l.address.toLowerCase(), from: address(l.topics[1]!), to: address(l.topics[2]!), tokenId: BigInt(l.topics[3]!).toString() }))
}

function groups(addresses: string[]): string[][] {
	const out: string[][] = []
	for (let i = 0; i < addresses.length; i += LOG_ADDRESSES) out.push(addresses.slice(i, i + LOG_ADDRESSES))
	return out
}

let following: Promise<void> | undefined
let followedAt = 0

/** Applies the transfers since `block`. A failure is logged and changes nothing (the next follow reads the same range). */
function follow(): Promise<void> {
	if (Date.now() - followedAt < FOLLOW_FRESH_MS) return Promise.resolve()
	following ??= followOnce()
		.catch((err) => console.warn('nfts: following transfers', err instanceof Error ? err.message : err))
		.finally(() => {
			followedAt = Date.now()
			following = undefined
		})
	return following
}

async function followOnce() {
	await load()
	const addresses = groups([...state.collections.keys()])
	if (!state.block || !addresses.length) return
	const from = state.block - OVERLAP
	// One batch: its calls are answered by the same node, so the head and the logs agree.
	const [top, ...answers] = await rpcMany([{ method: 'eth_blockNumber', params: [] }, ...addresses.map((a) => logsReq(a, from, 'latest'))], { background: true, batchSize: 50 })
	const now = Number(BigInt(fail(top as Hex | Error)))
	if (now < state.block) return // a node behind the one that answered last time
	if (now - state.block > RESCAN_GAP) {
		// The server was off for a day or more: a new scan is quicker than the logs.
		console.warn(`nfts: ${now - state.block} blocks behind, scanning the collections again`)
		state.block = 0
		state.collections.clear()
		changed()
		return
	}
	if (now - state.block <= LOG_STEP) {
		if (applyTransfers(state.collections, transfersIn(answers))) changed()
		state.block = now
		return
	}
	// A long gap, read in steps; each step's progress is kept.
	for (let start = from; start <= now; start += LOG_STEP) {
		const end = Math.min(start + LOG_STEP - 1, now)
		const step = await rpcMany(addresses.map((a) => logsReq(a, start, end)), { background: true })
		if (applyTransfers(state.collections, transfersIn(step))) changed()
		state.block = Math.max(state.block, end)
	}
}

// ---------- an account's NFTs ----------

/** What one multicall confirms: per collection, `owner`'s balance and the ids it really holds of those asked. */
async function confirm(owner: Hex, collections: string[], candidates: Map<string, string[]>) {
	const calls: Call[] = collections.map((c) => ({ to: c as Hex, abi: erc721Abi, functionName: 'balanceOf', args: [owner] }))
	const asked: [string, string][] = []
	for (const c of collections) for (const id of candidates.get(c) ?? []) asked.push([c, id])
	calls.push(...asked.map(([c, id]): Call => ({ to: c as Hex, abi: erc721Abi, functionName: 'ownerOf', args: [BigInt(id)] })))
	const out = await readMany(calls, { strict: true })
	const balances = new Map<string, number>()
	collections.forEach((c, i) => typeof out[i] === 'bigint' && balances.set(c, Number(out[i])))
	const ids = new Map<string, string[]>()
	asked.forEach(([c, id], i) => {
		const who = out[collections.length + i]
		if (typeof who === 'string' && who.toLowerCase() === owner) ids.set(c, [...(ids.get(c) ?? []), id])
	})
	return { balances, ids }
}

/** The ids the index gives `owner` in each collection. */
function candidatesOf(owner: string, collections: string[]): Map<string, string[]> {
	const out = new Map<string, string[]>()
	for (const c of collections) {
		const ids: string[] = []
		for (const [id, who] of state.collections.get(c) ?? []) if (who === owner) ids.push(id)
		out.set(c, ids)
	}
	return out
}

/**
 * The ids `owner` holds in `collections`, each confirmed by ownerOf just now, and how many more balanceOf says it
 * holds. Where the index is off, the transfers are followed, then the collection is scanned again; after 25 s, what's
 * confirmed so far is the answer.
 */
export async function ownedIds(owner: Hex, collections: Hex[]): Promise<{ ids: Map<string, string[]>; missing: Map<string, number> }> {
	const deadline = Date.now() + OWNED_BUDGET_MS
	const who = owner.toLowerCase() as Hex
	const all = collections.map((c) => c.toLowerCase())
	await load()

	let { balances, ids } = await confirm(who, all, candidatesOf(who, all))
	// A broken contract or two is usual; when most balances don't answer, it's the node.
	if (balances.size < all.length / 2) throw new UpstreamError('Most NFT balances could not be read from the EVM RPC')
	const held = all.filter((c) => (balances.get(c) ?? 0) > 0)
	const off = () => held.filter((c) => (ids.get(c)?.length ?? 0) < balances.get(c)!)

	/** Checks the collections still off again, unless the time is up; keeps what's confirmed. */
	async function recheck(step: () => Promise<unknown>) {
		const todo = off()
		if (!todo.length) return
		const left = deadline - Date.now()
		if (left <= 0) return
		const done = await Promise.race([step().then(() => true, () => true), Bun.sleep(left).then(() => false)])
		if (!done) return
		const again = await confirm(who, todo, candidatesOf(who, todo)).catch(() => undefined)
		for (const c of todo) if (again?.ids.has(c)) ids.set(c, again.ids.get(c)!)
	}

	await recheck(follow)
	await recheck(() => {
		const stale = off().filter((c) => scans.has(c) || Date.now() - (scannedAt.get(c) ?? 0) > RESCAN_AFTER_MS)
		return Promise.all(stale.map((c) => scan(c, false)))
	})

	const missing = new Map<string, number>()
	for (const c of held) {
		const short = balances.get(c)! - (ids.get(c)?.length ?? 0)
		if (short > 0) missing.set(c, short)
	}
	ids = new Map([...ids].filter(([c]) => held.includes(c)))
	return { ids, missing }
}

// ---------- in the background ----------

let kept = false

/**
 * Called once when the server starts: loads the file, then, in the background, indexes every listed collection that
 * isn't yet, one after the other, and follows the transfers every 20 minutes. A collection forgotten by a long gap is
 * indexed again on the next pass.
 */
export function keepOwners(): void {
	if (kept) return
	kept = true
	const pass = async () => {
		await load()
		await follow()
		const listed = (await registry()).filter((c) => c.whitelisted && c.standard === 'erc721').map((c) => c.address)
		const todo = listed.filter((c) => !state.collections.has(c))
		if (!todo.length) return
		const started = Date.now()
		for (const c of todo) await scan(c, true).catch((err) => console.warn(`nfts: scanning ${c}`, err instanceof Error ? err.message : err))
		console.log(`nfts: indexed the owners of ${todo.length} collections in ${((Date.now() - started) / 1000).toFixed(1)} s`)
		save()
	}
	const run = () => pass().catch((err) => console.warn('nfts: owners pass', err instanceof Error ? err.message : err))
	void run()
	setInterval(run, FOLLOW_EVERY_MS).unref?.()
}
