// The NFTs an account owns, as /api/nfts/owned serves them. Which ones it holds: the EVM collections' owners, confirmed
// on chain (owners.ts), and the legacy CW721 collections' `tokens {owner}` on the LCD. Names and pictures are looked up
// when answering (meta-store.ts), so a later request brings the ones that came in since.
import type { Hex } from 'viem'
import { cached, firstIn, invalidate } from '../cache'
import { LEGACY_CW721, TALIS_HOME, talisTokenUrl } from './constants'
import { blockscoutCopy, knownMeta, metasOf, type Held } from './meta-store'
import { ownedIds } from './owners'
import { cwTokenList, registry, type CollectionRecord, type CwTokens } from './registry'
import type { OwnedNft } from './types'
import { wasm } from './upstream'

const HELD_TTL_MS = 30_000
const FRESH_GAP_MS = 5_000
/** Names and pictures asked for per request, and how long the answer waits for them; the rest go on in the background. */
const READ_PER_REQUEST = 120
const READ_WAIT_MS = 3_000

/** What the account holds; `count` instead of an id when only the number is known. */
type Holding = Held & { count?: true }

/**
 * Every NFT an account holds in the collections the app lists: Talis's EVM ones and its legacy CW721 ones. `fresh` drops
 * the cached list of what's held first (after a transfer), at most once every 5 s per account.
 */
export async function ownedNfts(account: { evm: Hex; inj: string }, fresh = false): Promise<OwnedNft[]> {
	const key = `nfts:held:${account.inj}`
	if (fresh && firstIn(FRESH_GAP_MS, `nfts:fresh:${account.inj}`)) invalidate(key)
	const held = await cached(key, HELD_TTL_MS, () => holdings(account))

	const items = held.filter((h) => !h.count)
	const unread = items.filter((h) => !knownMeta(h.rec.address, h.tokenId))
	const asked = metasOf(unread.slice(0, READ_PER_REQUEST))
	// Names more than a week old are shown and read again, never waited for.
	void metasOf(items.filter((h) => knownMeta(h.rec.address, h.tokenId)?.stale).slice(0, READ_PER_REQUEST))
	await Promise.race([asked, Bun.sleep(READ_WAIT_MS)])
	return held.map(toOwned)
}

function toOwned(h: Holding): OwnedNft {
	const collectionName = h.rec.name || 'Unnamed collection'
	if (h.count) return { collection: h.rec.address, collectionName, standard: h.rec.standard, tokenId: '', name: collectionName, amount: h.amount, transferable: false, talisUrl: TALIS_HOME }
	const meta = knownMeta(h.rec.address, h.tokenId)
	return {
		collection: h.rec.address,
		collectionName,
		standard: h.rec.standard,
		tokenId: h.tokenId,
		name: meta?.name ?? collectionName,
		image: meta?.image,
		amount: h.amount,
		transferable: h.rec.transferable,
		talisUrl: talisTokenUrl(h.rec.address, h.tokenId),
		...(meta ? {} : { unread: true as const }),
	}
}

/** Which NFTs the account holds, sorted by collection name then the token's number (the page shows the first ones). */
async function holdings(account: { evm: Hex; inj: string }): Promise<Holding[]> {
	const listed = new Map((await registry()).filter((c) => c.whitelisted).map((c) => [c.address, c]))
	const erc721 = [...listed.values()].filter((c) => c.standard === 'erc721')
	const [owned, copy, cw] = await Promise.all([ownedIds(account.evm, erc721.map((c) => c.address as Hex)), blockscoutCopy(account.evm, listed), ownedCw(account.inj, listed)])

	const out: Holding[] = []
	for (const [address, ids] of owned.ids) for (const tokenId of ids) out.push({ rec: listed.get(address)!, tokenId, amount: '1' })
	for (const [address, count] of owned.missing) out.push({ rec: listed.get(address)!, tokenId: '', amount: String(count), count: true })
	// ERC-1155 holdings only Blockscout lists (no ERC-1155 collection is whitelisted today).
	for (const h of copy ?? []) if (h.rec.standard === 'erc1155') out.push(h)
	out.push(...cw)
	return out.sort(byCollectionThenNumber)
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

function byCollectionThenNumber(a: Holding, b: Holding): number {
	const byName = collator.compare(a.rec.name, b.rec.name) || a.rec.address.localeCompare(b.rec.address)
	if (byName) return byName
	if (a.count || b.count) return a.count ? 1 : -1 // the ones counted, without an id, last
	// EVM ids are uint256 (Talis's: index << 32); CW721 ids are short strings, mostly numbers.
	if (/^\d+$/.test(a.tokenId) && /^\d+$/.test(b.tokenId)) return BigInt(a.tokenId) < BigInt(b.tokenId) ? -1 : BigInt(a.tokenId) > BigInt(b.tokenId) ? 1 : 0
	return collator.compare(a.tokenId, b.tokenId)
}

/** CW721 `tokens {owner}` pages of 30 per legacy collection. */
const OWNED_PAGES = 10

async function ownedCw(owner: string, listed: Map<string, CollectionRecord>): Promise<Holding[]> {
	const perCollection = await Promise.all(
		LEGACY_CW721.map(async (address) => {
			const ids: string[] = []
			for (let page = 0; page < OWNED_PAGES; page++) {
				const after = ids.at(-1)
				const list = cwTokenList(await wasm<CwTokens>(address, { tokens: { owner, limit: 30, ...(after ? { start_after: after } : {}) } }))
				ids.push(...list.map((t) => t.tokenId))
				if (list.length < 30) break
			}
			return ids.map((tokenId) => ({ rec: listed.get(address)!, tokenId, amount: '1' }))
		}),
	)
	return perCollection.flat()
}
