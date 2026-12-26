// A list of transactions loaded a page at a time, on demand ("Load more"): an address's or a block's, or an EVM
// contract's from the node's logs (address/contract-txs.ts).
import type { ExplorerTx, Page } from './api'

export const PAGE_SIZE = 20

type Fetch = (skip: number, limit: number, signal: AbortSignal) => Promise<Page<ExplorerTx>>

export class TxPager {
	/** Undefined until the first page arrives. */
	items = $state.raw<ExplorerTx[]>()
	/** How many there are in all, as the API counts them; Infinity while that's unknown and there is more to look through. */
	total = $state(0)
	/** How far back the list has looked (ms), for a list that looks back through time. */
	since = $state<number>()
	loading = $state(false)
	error = $state('')
	#fetch: Fetch | undefined
	#controller: AbortController | undefined

	get more(): boolean {
		return !!this.items && this.items.length < this.total
	}

	/** Starts over with another list (and drops a request still running for the last one). */
	reset(fetch: Fetch) {
		this.stop()
		this.#fetch = fetch
		this.items = undefined
		this.total = 0
		this.since = undefined
		this.error = ''
		void this.next()
	}

	/** Loads the next page (the first one after reset, or again after an error). */
	async next() {
		if (!this.#fetch || this.loading) return
		const controller = (this.#controller = new AbortController())
		this.loading = true
		this.error = ''
		try {
			const page = await this.#fetch(this.items?.length ?? 0, PAGE_SIZE, controller.signal)
			if (controller.signal.aborted) return
			// Offsets shift when new transactions arrive between pages: skip the ones already listed. A contract's list may
			// find something newer than the last it gave (an old call the node's index had): newest first, always.
			const seen = new Set(this.items?.map((tx) => tx.hash))
			this.items = [...(this.items ?? []), ...page.items.filter((tx) => !seen.has(tx.hash))].sort((a, b) => b.block_number - a.block_number)
			this.total = page.total
			this.since = page.since
		} catch (err) {
			if (!controller.signal.aborted) this.error = err instanceof Error ? err.message : 'The explorer API did not answer.'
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
