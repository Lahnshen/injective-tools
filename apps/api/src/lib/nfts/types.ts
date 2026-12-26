// The /api/nfts response shapes. apps/web/src/lib/features/nfts/types.ts mirrors them (keep the two in step).

export type NftStandard = 'erc721' | 'erc1155' | 'cw721'

export type OwnedNft = {
	/** Lowercase 0x… (EVM collections), or inj1… (CosmWasm ones). */
	collection: string
	collectionName: string
	standard: NftStandard
	/** Empty for NFTs whose numbers couldn't be read just now: then `amount` says how many of the collection there are. */
	tokenId: string
	/** Its name in its metadata; the collection's while that isn't read (`unread`) or when it has none. */
	name: string
	image?: string
	/** How many: of an ERC-1155 token, or of the collection when there's no id; '1' otherwise. */
	amount: string
	/** False when the collection blocks transfers. */
	transferable: boolean
	/** The item's page on Talis. */
	talisUrl: string
	/** Its name and picture are still being read: ask again in a few seconds. */
	unread?: true
}
