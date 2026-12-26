// The collections the portfolio shows: Talis's EVM collections (made by its factories and whitelisted in its
// RoyaltyRegistry) and Talis's legacy CW721 collections that never moved to EVM. Built from chain data, refreshed every
// hour in the background, and kept in .data/nfts-collections.json so a restart serves the last list at once. Only the
// discovery of new collections needs Blockscout: without it the build goes on with the last list and the seeds.
import { parseAbi, type Hex } from 'viem'
import { UpstreamError } from '../http'
import { readData, writeData } from '../store'
import { mapLimit } from '../tokens/util'
import { COLLECTION_CREATED_TOPIC, LEGACY_CW721, ROYALTY_REGISTRY, SEED_EVM_COLLECTIONS, TALIS_FACTORIES } from './constants'
import type { NftStandard } from './types'
import { blockscout, readContract, wasm } from './upstream'

export type CollectionRecord = {
	/** Lowercase 0x…, or inj1…. */
	address: string
	standard: NftStandard
	name: string
	/** RoyaltyRegistry.isWhitelisted (EVM); true for the legacy CW721 list. Only these are shown. */
	whitelisted: boolean
	/** Talis721 features().transferable; true when unknown. */
	transferable: boolean
}

type RegistryFile = { builtAt: number; collections: CollectionRecord[] }

const FILE = 'nfts-collections.json'
const TTL_MS = 60 * 60_000
/** After a failed build or CW721 pass, wait this long before the next try (a 429 means the LCD/Blockscout is saturated). */
const RETRY_AFTER_FAILURE_MS = 15 * 60_000

const registryAbi = parseAbi(['function isWhitelisted(address) view returns (bool)'])
const talis721Abi = parseAbi([
	'function features() view returns (bool transferable, bool metadataMutable, bool redeemable)',
	'function name() view returns (string)',
])
/** Discovery pages through Blockscout, which may hang: the build doesn't wait for it longer than this. */
const DISCOVER_MS = 20_000

type Log = { topics: (string | null)[]; decoded?: { parameters?: { name: string; value: string }[] } | null }
type LogPage = { items: Log[]; next_page_params: Record<string, string | number> | null }

/** Every collection the Talis factories created: address → name and standard. */
async function discover(): Promise<Map<string, { name: string; standard: NftStandard }>> {
	const found = new Map<string, { name: string; standard: NftStandard }>()
	for (const factory of TALIS_FACTORIES) {
		let after: LogPage['next_page_params'] = null
		for (let page = 0; page < 20; page++) {
			const q = new URLSearchParams({ topic: COLLECTION_CREATED_TOPIC })
			if (after) for (const [k, v] of Object.entries(after)) q.set(k, String(v))
			const res = await blockscout<LogPage>(`/addresses/${factory}/logs?${q}`)
			for (const log of res.items) {
				if (log.topics[0]?.toLowerCase() !== COLLECTION_CREATED_TOPIC || !log.topics[1]) continue
				const address = `0x${log.topics[1].slice(26)}`.toLowerCase()
				const param = (name: string) => log.decoded?.parameters?.find((p) => p.name === name)?.value
				// TokenStandard enum: 0 = ERC-721, 1 = ERC-1155. The 1155 factory makes only 1155s.
				const standard: NftStandard = param('standard') === '1' || factory === TALIS_FACTORIES[1] ? 'erc1155' : 'erc721'
				found.set(address, { name: param('name') ?? '', standard })
			}
			after = res.next_page_params
			if (!after) break
		}
	}
	return found
}

const whitelisted = (address: string) => readContract<boolean>(ROYALTY_REGISTRY, registryAbi, 'isWhitelisted', [address as Hex]).catch(() => undefined)

/** Transferability of a whitelisted EVM collection, and its name when the factory's log gave none. */
async function evmDetails(rec: CollectionRecord): Promise<CollectionRecord> {
	const [name, transferable] = await Promise.all([
		rec.name || readContract<string>(rec.address, talis721Abi, 'name').then((name) => name.trim(), () => ''),
		readContract<readonly [boolean, boolean, boolean]>(rec.address, talis721Abi, 'features').then((f) => f[0], () => rec.transferable),
	])
	return { ...rec, name, transferable }
}

async function build(previous: RegistryFile | undefined): Promise<RegistryFile> {
	const before = new Map(previous?.collections.map((c) => [c.address, c]))
	const created = await Promise.race([discover(), Bun.sleep(DISCOVER_MS).then(() => Promise.reject(new Error('timed out')))]).catch((err: unknown) => {
		console.warn('nfts: discovering collections (going on with the last list):', err instanceof Error ? err.message : err)
		return new Map<string, { name: string; standard: NftStandard }>()
	})
	for (const old of previous?.collections ?? []) if (old.standard !== 'cw721' && !created.has(old.address)) created.set(old.address, { name: old.name, standard: old.standard })
	for (const seed of SEED_EVM_COLLECTIONS) if (!created.has(seed)) created.set(seed, { name: '', standard: 'erc721' })

	const evm = await mapLimit([...created], 6, async ([address, info]): Promise<CollectionRecord> => {
		const old = before.get(address)
		const rec: CollectionRecord = {
			address,
			standard: info.standard,
			name: info.name || old?.name || '',
			// A failed check keeps the last answer, so one flaky call doesn't drop a collection.
			whitelisted: (await whitelisted(address)) ?? old?.whitelisted ?? false,
			transferable: old?.transferable ?? true,
		}
		return rec.whitelisted ? evmDetails(rec) : rec
	})

	const cw = await mapLimit(LEGACY_CW721, 2, async (address): Promise<CollectionRecord> => {
		const name = await wasm<{ name: string }>(address, { contract_info: {} }).then((info) => info.name, () => undefined)
		return { address, standard: 'cw721', name: name || before.get(address)?.name || '', whitelisted: true, transferable: true }
	})

	return { builtAt: Date.now(), collections: [...evm, ...cw] }
}

let current: RegistryFile | undefined
let building: Promise<RegistryFile> | undefined
let buildFailedAt = 0

function rebuild(): Promise<RegistryFile> {
	building ??= build(current)
		.then((next) => {
			current = next
			void writeData(FILE, next)
			return next
		})
		.catch((err: unknown) => {
			buildFailedAt = Date.now()
			throw err
		})
		.finally(() => (building = undefined))
	return building
}

/**
 * All known collections (listed or not). The first call ever waits for a build (about 15 s, started when the server
 * starts); later ones never wait. A failed refresh is retried 15 minutes later, not on every call.
 */
export async function registry(): Promise<CollectionRecord[]> {
	current ??= await readData<RegistryFile>(FILE)
	cwUris ??= (await readData<Record<string, CwUris>>(URI_FILE)) ?? {}
	void refreshUris()
	if (!current) {
		// Nothing to serve yet: a build that failed moments ago is not retried for every visitor at once.
		if (!building && Date.now() - buildFailedAt < 30_000) throw new UpstreamError('The NFT collections are still loading. Try again in a minute.', 503)
		return (await rebuild()).collections
	}
	if (Date.now() - current.builtAt > TTL_MS && (building || Date.now() - buildFailedAt > RETRY_AFTER_FAILURE_MS))
		rebuild().catch((err) => console.error('nfts: registry refresh', err instanceof Error ? err.message : err))
	return current.collections
}

// ---------- metadata URIs of the legacy CW721 tokens ----------

type CwToken = string | { token_id: string; metadata_uri?: string }
export type CwTokens = { tokens?: CwToken[]; ids?: string[] }

/** Token ids (and metadata URIs when the contract returns them) from any CW721 token list shape. */
export function cwTokenList(data: CwTokens): { tokenId: string; uri?: string }[] {
	if (Array.isArray(data.ids)) return data.ids.map((tokenId) => ({ tokenId }))
	return (data.tokens ?? []).map((t) => (typeof t === 'string' ? { tokenId: t } : { tokenId: t.token_id, uri: t.metadata_uri }))
}

/** Token id → metadata URI of one collection, and when it was read. */
type CwUris = { at: number; uris: Record<string, string> }

const URI_FILE = 'nfts-cw721-uris.json' // ~1.5 MB
const URI_TTL_MS = 24 * 60 * 60_000
/** Pause between the pass's LCD queries: ~3/s at most, leaving the shared LCD budget to visitors. */
const URI_GAP_MS = 300

let cwUris: Record<string, CwUris> | undefined
let urisRunning = false
let urisFailedAt = 0

/** The metadata URI of a legacy CW721 token; undefined when it has none. Throws until the collection's have been read. */
export function cwTokenUri(address: string, tokenId: string): string | undefined {
	const uris = cwUris?.[address]?.uris
	if (!uris) throw new UpstreamError('Metadata not read yet', 503)
	return Object.hasOwn(uris, tokenId) ? uris[tokenId] : undefined
}

/** Every token's metadata URI: Talis's CW721s return them from all_tokens (30 per page). */
async function readUris(address: string): Promise<CwUris> {
	const uris: Record<string, string> = {}
	let startAfter: string | undefined
	for (let page = 0; page < 1_000; page++) {
		if (page) await Bun.sleep(URI_GAP_MS)
		const list = cwTokenList(await wasm<CwTokens>(address, { all_tokens: { limit: 30, ...(startAfter ? { start_after: startAfter } : {}) } }))
		for (const t of list) if (t.uri) uris[t.tokenId] = t.uri
		if (list.length < 30) break
		startAfter = list.at(-1)!.tokenId
	}
	return { at: Date.now(), uris }
}

/**
 * Reads the six collections' URIs once a day in the background (~470 queries, one at a time), so a wallet's pictures
 * need no query per token. Never two passes at once; a failure (after http.ts's and wasm()'s own 429 retries) ends the
 * pass and holds off the next one for 15 minutes, instead of every page view starting it again.
 */
async function refreshUris() {
	if (urisRunning || Date.now() - urisFailedAt < RETRY_AFTER_FAILURE_MS) return
	urisRunning = true
	try {
		for (const address of LEGACY_CW721) {
			if (Date.now() - (cwUris?.[address]?.at ?? 0) < URI_TTL_MS) continue
			cwUris = { ...cwUris, [address]: await readUris(address) }
			await writeData(URI_FILE, cwUris)
		}
	} catch (err) {
		urisFailedAt = Date.now()
		console.error('nfts: CW721 metadata URIs', err instanceof Error ? err.message : err)
	} finally {
		urisRunning = false
	}
}
