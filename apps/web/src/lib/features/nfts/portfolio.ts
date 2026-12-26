import type { Holding, PortfolioProvider } from '$lib/portfolio/types'
import { getOwned, safeImage } from './api'
import type { OwnedNft } from './types'

// The NFTs section of the portfolio: the account's NFTs from Talis collections, by collection. They carry no price and
// don't count toward net worth: only Talis has floor prices, and a recent sale isn't one. Each one links out to the NFT
// on Talis; the connected account can also send it.
export const provider: PortfolioProvider = async (injectiveAddress) => {
	const owned = await getOwned(injectiveAddress)
	if (!owned.length) return null

	const holdings = [...owned].sort(byNumber).map(
		(nft): Holding => ({
			id: `${nft.collection}:${nft.tokenId}`,
			label: nft.name,
			sublabel: nft.collectionName,
			image: safeImage(nft.image),
			// ERC-1155: how many of it.
			detail: nft.amount !== '1' ? `×${nft.amount}` : undefined,
			external: { label: 'View on Talis', href: nft.talisUrl },
			nft,
		}),
	)

	return { key: 'nfts', title: 'NFTs', holdings }
}

const numeric = /^\d+$/

/**
 * By collection, then by the token's number: not by name, which arrives later (`unread`) and would move the tiles.
 * Numbers are compared as BigInt (Talis721 ids are up to 2^256); a CW721 id may be any text.
 */
export function byNumber(a: OwnedNft, b: OwnedNft): number {
	const byCollection = a.collectionName.localeCompare(b.collectionName) || a.collection.localeCompare(b.collection)
	if (byCollection) return byCollection
	if (numeric.test(a.tokenId) && numeric.test(b.tokenId)) {
		const x = BigInt(a.tokenId)
		const y = BigInt(b.tokenId)
		return x < y ? -1 : x > y ? 1 : 0
	}
	return a.tokenId.localeCompare(b.tokenId, undefined, { numeric: true })
}
