// Reading one token's holders, page after page, and what came of it. Kept at module level, so the page opened again shows
// the last list at once. Stop keeps what's read; a page that failed is asked for again by Retry, from where it stopped.
import { kindOf } from './kinds'
import { MAX_HOLDERS, rank, Unreadable, type Holder, type Ranked } from './holders'
import { NotListable, pager, sourceOf, type Pager, type Source } from './read'

type Status = 'idle' | 'reading' | 'done' | 'stopped' | 'failed'

class HolderRead {
	denom = $state('')
	status = $state<Status>('idle')
	/** Why it failed. */
	error = $state('')
	/** It failed for good: trying again won't help (INJ, a CW20 whose balances can't be read). */
	final = $state(false)
	/** Pages read, and holders so far. */
	page = $state(0)
	count = $state(0)
	/** It stopped at MAX_HOLDERS. */
	cut = $state(false)
	/** Total supply in base units, when known. */
	supply = $state<bigint>()
	/** Biggest first; set once reading ends (stopped or failed included). */
	holders = $state.raw<Ranked[]>([])

	/** Every holder in the list: nothing stopped it, nothing failed. */
	complete = $derived(this.status === 'done' && !this.cut)

	#read: Holder[] = []
	#next?: Pager
	#source?: Source
	#abort?: AbortController

	/** Reads `denom`'s holders from the start. */
	async start(denom: string) {
		this.#abort?.abort()
		const abort = (this.#abort = new AbortController())
		Object.assign(this, { denom, status: 'reading', error: '', final: false, page: 0, count: 0, cut: false, supply: undefined, holders: [] })
		this.#read = []
		this.#next = undefined
		this.#source = undefined
		try {
			const { source, supply } = await sourceOf(denom, abort.signal)
			if (abort.signal.aborted) return
			this.supply = supply
			this.#source = source
			this.#next = pager(source)
		} catch (err) {
			this.#fail(err, abort.signal)
			return
		}
		await this.#run(abort.signal)
	}

	/** Goes on from the page that failed, or starts over when it failed before the first. */
	async retry() {
		if (this.status !== 'failed' || this.final) return
		if (!this.#next) return this.start(this.denom)
		const abort = (this.#abort = new AbortController())
		this.status = 'reading'
		this.error = ''
		await this.#run(abort.signal)
	}

	/** Stops reading; what's read so far stays, marked not complete. */
	stop() {
		if (this.status !== 'reading') return
		this.#abort?.abort()
		this.holders = rank(this.#read)
		this.status = 'stopped'
	}

	async #run(signal: AbortSignal) {
		const next = this.#next!
		try {
			for (;;) {
				const { holders, done } = await next(signal)
				if (signal.aborted) return
				for (const h of holders) {
					this.#read.push(h)
					// Sorted out page by page, so the filters have it at once at the end.
					kindOf(h.address)
				}
				this.page++
				if (this.#read.length >= MAX_HOLDERS) {
					this.#read.length = MAX_HOLDERS
					this.cut = true
				}
				this.count = this.#read.length
				if (done || this.cut) break
			}
			// A CW20 with a supply and no balances under the usual keys keeps them some other way.
			if (!this.#read.length && this.supply && this.#source?.kind === 'cw20') throw new Unreadable()
		} catch (err) {
			this.#fail(err, signal)
			return
		}
		this.holders = rank(this.#read)
		this.status = 'done'
	}

	#fail(err: unknown, signal: AbortSignal) {
		if (signal.aborted) return
		this.final = err instanceof NotListable || err instanceof Unreadable
		this.error = err instanceof Error ? err.message : String(err)
		this.holders = rank(this.#read)
		this.status = 'failed'
	}
}

export const holderRead = new HolderRead()
