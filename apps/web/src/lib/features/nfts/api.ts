// The /api/nfts endpoints the portfolio uses, and the helpers its NFT section shares.
import { apiGet } from '$lib/api'
import type { OwnedNft } from './types'

const enc = encodeURIComponent

// Right after a transfer the API's 30 s cache, and a node a few seconds behind the chain, can still list the NFT that
// was sent. The transfer dialogs note it here: the next list asks the API for a fresh one, and a whole NFT
// that left stays hidden for a few minutes.
const SENT_HIDE_MS = 3 * 60_000
const stale = new Set<string>()
const sentAt = new Map<string, number>()

/** Called after a confirmed transfer from `account` (inj1…). `whole`: the account no longer holds any of the token. */
export function noteTransfer(account: string, collection: string, tokenId: string, whole: boolean) {
	const a = account.toLowerCase()
	stale.add(a)
	if (whole) sentAt.set(`${a}|${collection}|${tokenId}`, Date.now())
}

/** The NFTs an account (inj1… or 0x…) holds. */
export async function getOwned(address: string): Promise<OwnedNft[]> {
	const a = address.toLowerCase()
	const fresh = stale.delete(a)
	const list = await apiGet<OwnedNft[]>(`/nfts/owned/${enc(address)}${fresh ? '?fresh=1' : ''}`)
	const now = Date.now()
	return list.filter((nft) => {
		const at = sentAt.get(`${a}|${nft.collection}|${nft.tokenId}`)
		return at === undefined || now - at > SENT_HIDE_MS
	})
}

/** A metadata image URL the page may load: https, or a data:image. Metadata is anyone's, so nothing else gets through. */
export const safeImage = (url: string | undefined) => (url && (/^https:\/\//i.test(url) || /^data:image\//i.test(url)) ? url : undefined)
