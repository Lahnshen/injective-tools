// Names and pictures of NFTs, once read, stay: in memory and in .data/nfts-meta.json, so a list is complete at once
// after a restart, and slow metadata hosts (Lumera answers in 0.2–15 s, sometimes not at all) are asked once per token.
// Sources, in order: Blockscout's copy when it's up (a few requests list all of an account's NFTs with their names and
// pictures), else the token URI read on chain and the JSON it points to.
import { parseAbi, type Hex } from 'viem'
import { orOnChain } from '../evm-holdings'
import { UpstreamError } from '../http'
import { readMany, type Call } from '../memes/rpc'
import { readData, writeData } from '../store'
import { isImage, metaAt, parseMeta, type Meta } from './metadata'
import { cwTokenUri, type CollectionRecord } from './registry'
import { blockscout, imageUrl, ipfsToHttp } from './upstream'

export type Item = { rec: CollectionRecord; tokenId: string }
export type Known = Meta & { stale: boolean }

const FILE = 'nfts-meta.json'
/** "<address>:<id>" → [readAtMs, name, image] */
type MetaFile = Record<string, [number, string | null, string | null]>

const MAX_ENTRIES = 40_000
/** A data: picture longer than this is kept in memory only: it would make the file heavy. */
const LONG_DATA_URI = 1_000
/** Older than this, a name and picture are still shown, and read again in the background. */
const STALE_MS = 7 * 24 * 3_600_000
const SAVE_DELAY_MS = 10_000
const SAVE_GAP_MS = 30_000
/** tokenURI per multicall: 53 took 0.24 s, 135 once took 18 s. */
const URI_CHUNK = 50
/** A token URI that timed out or answered 5xx/429 is asked again this many times, this long apart. */
const RETRIES = 2
const RETRY_GAP_MS = 10_000
/** Blockscout never holds an answer up longer than this. */
const BLOCKSCOUT_WAIT_MS = 2_500

const store = new Map<string, MetaFile[string]>()
let loaded: Promise<void> | undefined

const keyOf = (address: string, tokenId: string) => `${address}:${tokenId}`

const load = () =>
	(loaded ??= readData<MetaFile>(FILE).then((file) => {
		// Oldest first, so the Map's order is the order entries go when it's full.
		for (const [key, entry] of Object.entries(file ?? {}).sort((a, b) => a[1][0] - b[1][0])) store.set(key, entry)
	}))

let savedAt = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined

function save() {
	saveTimer = undefined
	savedAt = Date.now()
	const file: MetaFile = {}
	for (const [key, entry] of store) if (!(entry[2]?.startsWith('data:') && entry[2].length > LONG_DATA_URI)) file[key] = entry
	void writeData(FILE, file)
}

/** The name and picture read for a token; undefined while they haven't been. */
export function knownMeta(address: string, tokenId: string): Known | undefined {
	const entry = store.get(keyOf(address, tokenId))
	if (!entry) return undefined
	return { name: entry[1] ?? undefined, image: entry[2] ?? undefined, stale: Date.now() - entry[0] > STALE_MS }
}

/** Keeps a token's name and picture (none: it has none, and isn't asked again for a week). */
export function keepMeta(address: string, tokenId: string, meta: Meta): void {
	const key = keyOf(address, tokenId)
	store.delete(key)
	store.set(key, [Date.now(), meta.name ?? null, meta.image ?? null])
	for (const oldest of store.keys()) {
		if (store.size <= MAX_ENTRIES) break
		store.delete(oldest)
	}
	saveTimer ??= setTimeout(save, Math.max(SAVE_DELAY_MS, savedAt + SAVE_GAP_MS - Date.now()))
}

// ---------- reading them ----------

const uriAbi = parseAbi(['function tokenURI(uint256) view returns (string)', 'function uri(uint256) view returns (string)'])

function uriCall({ rec, tokenId }: Item): Call {
	const functionName = rec.standard === 'erc1155' ? 'uri' : 'tokenURI'
	return { to: rec.address as Hex, abi: uriAbi, functionName, args: [BigInt(tokenId)] }
}

/** ERC-1155 URIs may hold "{id}": the id in 64 hex digits. */
const withId = (uri: string | undefined, { rec, tokenId }: Item) =>
	uri && rec.standard === 'erc1155' ? uri.replace(/\{id\}/g, BigInt(tokenId).toString(16).padStart(64, '0')) : uri

/** The token URIs of EVM items, one multicall; undefined for a token whose contract gives none. Throws when the call failed. */
async function evmUris(items: Item[]): Promise<(string | undefined)[]> {
	const out = await readMany(items.map(uriCall), { strict: true, perMulticall: URI_CHUNK })
	return items.map((item, i) => withId(typeof out[i] === 'string' && out[i] ? (out[i] as string) : undefined, item))
}

/** Worth asking again: a timeout, a 5xx or 429, a busy node, a CW721 list not read yet. Anything else is really gone. */
const transient = (err: unknown) =>
	err instanceof UpstreamError && (err.status >= 503 || /timed out|timeout|answered (5\d\d|429)|could not be reached|rate-limit|busy|EVM RPC/i.test(err.message))

const reading = new Map<string, Promise<void>>()

/** Reads one item: its URI (the first time from `uri`, read with others), then the JSON there; retried in the background. */
async function readItem(item: Item, uri: () => Promise<string | undefined>): Promise<void> {
	const { address } = item.rec
	for (let attempt = 0; ; attempt++) {
		try {
			const at = await (attempt ? (item.rec.standard === 'cw721' ? Promise.resolve(cwTokenUri(address, item.tokenId)) : evmUris([item]).then((u) => u[0])) : uri())
			// No URI: nothing to show. One we don't read (http:, a relative path…) fails below, not to be asked again.
			return keepMeta(address, item.tokenId, at ? await metaAt(at) : {})
		} catch (err) {
			if (!transient(err)) return keepMeta(address, item.tokenId, {})
			if (attempt >= RETRIES) return
			await Bun.sleep(RETRY_GAP_MS)
		}
	}
}

/**
 * Reads the names and pictures of `items` (in the order given; those already being read are only waited for).
 * Resolves when every one has been read, given up for now, or found to have none.
 */
export async function metasOf(items: Item[]): Promise<void> {
	await load()
	const todo = items.filter((i) => !reading.has(keyOf(i.rec.address, i.tokenId)) && (knownMeta(i.rec.address, i.tokenId)?.stale ?? true))
	const evm = todo.filter((i) => i.rec.standard !== 'cw721')
	for (let start = 0; start < evm.length; start += URI_CHUNK) {
		const chunk = evm.slice(start, start + URI_CHUNK)
		const uris = evmUris(chunk)
		uris.catch(() => undefined) // each item sees the failure through its own read
		chunk.forEach((item, i) => track(item, () => uris.then((u) => u[i])))
	}
	for (const item of todo) if (item.rec.standard === 'cw721') track(item, async () => cwTokenUri(item.rec.address, item.tokenId))
	await Promise.all(items.map((i) => reading.get(keyOf(i.rec.address, i.tokenId))))
}

function track(item: Item, uri: () => Promise<string | undefined>) {
	const key = keyOf(item.rec.address, item.tokenId)
	reading.set(key, readItem(item, uri).finally(() => reading.delete(key)))
}

// ---------- Blockscout's copy ----------

type BsInstance = {
	id: string
	image_url: string | null
	media_url: string | null
	media_type?: string | null
	metadata: Record<string, unknown> | null
	/** ERC-1155: the holder's balance (holder-filtered lists). */
	value?: string
}

/** Name and picture of a Blockscout instance; Blockscout's resolved image URLs win over the raw metadata. */
function instanceMeta(i: BsInstance): Meta {
	const meta = parseMeta(i.metadata)
	const media = ipfsToHttp(i.media_url)
	return { name: meta.name, image: imageUrl(i.image_url) ?? (media && isImage(media, i.media_type) ? media : undefined) ?? meta.image }
}

type Page<T> = { items: T[]; next_page_params: Record<string, string | number> | null }
type BsHeld = { token: { address_hash: string }; token_instances: BsInstance[] }

/** /nft/collections previews at most this many of an account's NFTs per collection; as many means "page through them". */
const PREVIEW = 9
const COLLECTION_PAGES = 10 // of 50 collections
const INSTANCE_PAGES = 20 // of 50 NFTs: up to 1,000 per collection

/** Every item of a paged Blockscout list, up to `pages` pages. */
async function allPages<T>(path: string, base: Record<string, string>, pages: number): Promise<T[]> {
	const out: T[] = []
	let next: Page<T>['next_page_params'] = null
	for (let page = 0; page < pages; page++) {
		const q = new URLSearchParams(base)
		for (const [k, v] of Object.entries(next ?? {})) q.set(k, String(v))
		const res: Page<T> = await blockscout<Page<T>>(`${path}?${q}`)
		out.push(...res.items)
		next = res.next_page_params
		if (!next) break
	}
	return out
}

export type Held = Item & { amount: string }

/**
 * The account's NFTs in the listed EVM collections as Blockscout lists them: one call lists the collections (every other
 * one is dropped there, before its NFTs are paged: airdropped spam would cost up to 20 pages each), then each collection
 * with more than the preview is paged on its own. Their names and pictures are kept as they come.
 */
async function blockscoutHeld(owner: Hex, listed: Map<string, CollectionRecord>): Promise<Held[]> {
	const held = await allPages<BsHeld>(`/addresses/${owner}/nft/collections`, { type: 'ERC-721,ERC-1155' }, COLLECTION_PAGES)
	const lists = await Promise.all(
		held.map(async (h): Promise<Held[]> => {
			const rec = listed.get(h.token.address_hash.toLowerCase())
			if (!rec) return []
			const instances =
				h.token_instances.length >= PREVIEW
					? await allPages<BsInstance>(`/tokens/${rec.address}/instances`, { holder_address_hash: owner }, INSTANCE_PAGES)
					: h.token_instances
			return instances.map((i) => {
				// Blockscout hasn't always read an instance's metadata: then it says nothing about it.
				if (i.metadata || i.image_url) keepMeta(rec.address, i.id, instanceMeta(i))
				return { rec, tokenId: i.id, amount: i.value ?? '1' }
			})
		}),
	)
	return lists.flat()
}

/**
 * What Blockscout lists for the account, if it answers within 2.5 s (orOnChain knows when it's down or behind); undefined
 * otherwise. A late answer still keeps its names and pictures for the next request.
 */
export async function blockscoutCopy(owner: Hex, listed: Map<string, CollectionRecord>): Promise<Held[] | undefined> {
	await load()
	return orOnChain(
		() => {
			const answer = blockscoutHeld(owner, listed)
			answer.catch(() => undefined)
			return Promise.race([answer, Bun.sleep(BLOCKSCOUT_WAIT_MS).then(() => Promise.reject(new Error('Blockscout took longer than 2.5 s')))])
		},
		async () => undefined,
	)
}
