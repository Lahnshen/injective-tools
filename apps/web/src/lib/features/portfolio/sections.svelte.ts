// The feature sections of the portfolio ($lib/portfolio/providers.ts), each loaded on its own and in parallel, so a
// slow or failing feature never holds up the others.
import { PROVIDERS } from '$lib/portfolio/providers'
import type { PortfolioSection } from '$lib/portfolio/types'
import { withTimeout } from '$lib/poll'
import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'

/** Section titles before their data arrives (skeletons, errors). */
const TITLES: Record<string, string> = {
	staking: 'Staking',
	'liquid-staking': 'Liquid staking',
	trading: 'Perps',
	orders: 'Limit orders',
	accounts: 'Trading accounts',
	lending: 'Hydro Lending',
	memes: 'Meme coins',
	nfts: 'NFTs',
	buyback: 'Community BuyBack',
}

const TIMEOUT_MS = 45_000

export type SectionSlot = {
	key: string
	title: string
	/** loading: first load (skeleton). ready: `section` is the answer (null = nothing there, hidden). error: `error` says why. */
	status: 'loading' | 'ready' | 'error'
	section: PortfolioSection | null
	error: string
}

export class PortfolioSections {
	slots = $state<SectionSlot[]>([])
	#address = ''
	/** Bumped per load; answers for an older load (another account) are dropped. */
	#generation = 0

	/** Loads every section for an account, from scratch (skeletons). */
	load(address: string) {
		this.#address = address
		const generation = ++this.#generation
		this.slots = PROVIDERS.map(({ key }) => ({ key, title: TITLES[key] ?? key, status: 'loading', section: null, error: '' }))
		for (const { key } of PROVIDERS) void this.#run(key, generation, false)
	}

	/** Loads every section again, keeping what's shown until the new answers arrive (after a tx). */
	reload() {
		if (!this.#address) return
		const generation = ++this.#generation
		for (const { key } of PROVIDERS) void this.#run(key, generation, true)
	}

	/** Reads one section again, quietly: what's shown stays if it fails (NFTs whose names are still being read). */
	refresh(key: string) {
		if (this.#address) void this.#run(key, this.#generation, true)
	}

	/** Takes holdings off a section at once (NFTs just sent), before its next answer says so too. */
	without(key: string, ids: Set<string>) {
		const slot = this.slots.find((s) => s.key === key)
		if (!slot?.section) return
		const holdings = slot.section.holdings.filter((h) => !ids.has(h.id))
		slot.section = holdings.length ? { ...slot.section, holdings } : null
	}

	/** Tries a failed section again. */
	retry(key: string) {
		const slot = this.slots.find((s) => s.key === key)
		if (slot) Object.assign(slot, { status: 'loading', error: '' })
		void this.#run(key, this.#generation, false)
	}

	clear() {
		this.#address = ''
		this.#generation++
		this.slots = []
	}

	async #run(key: string, generation: number, quiet: boolean) {
		const provider = PROVIDERS.find((p) => p.key === key)
		if (!provider) return
		const address = this.#address
		try {
			// The provider's requests start now, alongside the token list (not after its 1.7 MB): a provider waits for the
			// list itself just before it prices its holdings. The section shows once both are in, so its values are priced.
			// (loadTokens never throws; without prices the sections still show amounts.)
			const [section] = await withTimeout(Promise.all([Promise.resolve().then(() => provider.load(address)), tokens.loaded || loadTokens()]), TIMEOUT_MS)
			this.#settle(key, generation, { status: 'ready', section, error: '' })
		} catch (err) {
			// A background reload that fails keeps the last answer on screen.
			const slot = this.slots.find((s) => s.key === key)
			if (quiet && slot?.status === 'ready') return
			this.#settle(key, generation, { status: 'error', section: null, error: err instanceof Error ? err.message : String(err) })
		}
	}

	#settle(key: string, generation: number, next: Pick<SectionSlot, 'status' | 'section' | 'error'>) {
		if (generation !== this.#generation) return
		const slot = this.slots.find((s) => s.key === key)
		if (slot) Object.assign(slot, next)
	}
}
