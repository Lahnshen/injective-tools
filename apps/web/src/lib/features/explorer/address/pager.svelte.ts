// Blockscout lists of one address, loaded a page at a time on demand ("Load more") with Blockscout's cursor. Each list
// starts when its tab is first shown and keeps its pages while other tabs are shown.
import type { Hex } from 'viem'
import { blockscoutPage, type BsCursor } from '../evm'
import type { BsBalanceItem, BsCollectionItem, BsInternalItem, BsTransferItem, BsTxItem } from './api'

export class BsPager<T> {
	/** Undefined until the first page arrives. */
	items = $state.raw<T[]>()
	/** True while Blockscout has another page. */
	more = $state(false)
	loading = $state(false)
	error = $state('')
	#path: string
	#cursor: BsCursor | undefined
	#controller: AbortController | undefined

	constructor(path: string) {
		this.#path = path
	}

	/** Loads the first page unless it is loaded or loading (a tab calls this when shown). */
	start() {
		if (!this.items && !this.loading && !this.error) void this.next()
	}

	/** Loads the next page (the first one at the start, or again after an error). */
	async next() {
		if (this.loading || (this.items && !this.more)) return
		const controller = (this.#controller = new AbortController())
		this.loading = true
		this.error = ''
		try {
			const page = await blockscoutPage<T>(this.#path, this.#cursor, controller.signal)
			if (controller.signal.aborted) return
			this.items = [...(this.items ?? []), ...page.items]
			this.#cursor = page.next
			this.more = !!page.next
		} catch (err) {
			if (!controller.signal.aborted) this.error = err instanceof Error ? err.message : 'Blockscout did not answer.'
		} finally {
			if (this.#controller === controller) this.loading = false
		}
	}

	stop() {
		this.#controller?.abort()
		this.#controller = undefined
		this.loading = false
	}
}

/** Every Blockscout list of one address; none loads before its tab asks. */
export class AddressLists {
	txs: BsPager<BsTxItem>
	transfers: BsPager<BsTransferItem>
	/** A token contract's own transfers (of the token it is). */
	tokenTransfers: BsPager<BsTransferItem>
	balances: BsPager<BsBalanceItem>
	collections: BsPager<BsCollectionItem>
	internal: BsPager<BsInternalItem>

	constructor(address: Hex) {
		const at = `/addresses/${address}`
		this.txs = new BsPager(`${at}/transactions`)
		this.transfers = new BsPager(`${at}/token-transfers`)
		this.tokenTransfers = new BsPager(`/tokens/${address}/transfers`)
		this.balances = new BsPager(`${at}/tokens?type=ERC-20,ERC-404`)
		this.collections = new BsPager(`${at}/nft/collections?type=ERC-721,ERC-1155`)
		this.internal = new BsPager(`${at}/internal-transactions`)
	}

	stop() {
		for (const pager of [this.txs, this.transfers, this.tokenTransfers, this.balances, this.collections, this.internal]) pager.stop()
	}
}
