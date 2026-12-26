// Wallet balances of an account viewed with ?address= (not the connected one): the same API answer the balances
// store reads (bank, CW20 and plain ERC-20s), refreshed every 30 s while the tab is visible.
import { apiGet } from '$lib/api'
import { resolveTokens, tokens } from '$lib/tokens/tokens.svelte'
import type { Balance } from '$lib/tokens/types'

type BalancesResponse = { bank: Balance[]; cw20: Balance[]; evm?: Balance[]; missing?: ('cw20' | 'evm')[] }

const POLL_MS = 30_000

export class WatchedBalances {
	bank = $state.raw<Balance[]>([])
	cw20 = $state.raw<Balance[]>([])
	/** Plain ERC-20s on Injective EVM as { denom: 'erc20:<0x… EIP-55>', amount } (MultiVM ERC-20s are in bank). */
	evm = $state.raw<Balance[]>([])
	/** Parts the API couldn't read this time, or that aren't in yet: their balances are unknown, not zero. */
	missing = $state.raw<('cw20' | 'evm')[]>([])
	/** Only the bank's are in: the CW20s and ERC-20s come a second or two later. */
	partial = $state(false)
	/** The first answer arrived. */
	loaded = $state(false)
	error = $state('')
	#address = ''
	#request = 0
	/** The last request that was answered in full (or failed). */
	#answered = 0
	#timer: ReturnType<typeof setTimeout> | undefined

	/** Starts following an account (from scratch). */
	watch(address: string) {
		this.stop()
		this.#address = address
		void this.#load()
	}

	stop() {
		clearTimeout(this.#timer)
		this.#address = ''
		this.#request++
		this.bank = []
		this.cw20 = []
		this.evm = []
		this.missing = []
		this.partial = false
		this.loaded = false
		this.error = ''
	}

	refresh() {
		if (this.#address) void this.#load()
	}

	async #load() {
		const id = ++this.#request
		const address = this.#address
		clearTimeout(this.#timer)
		if (!this.loaded) void this.#bankFirst(address, id)
		try {
			const res = await apiGet<BalancesResponse>(`/tokens/balances/${address}`)
			if (id !== this.#request) return
			// A part the API couldn't read keeps the last answer for it, like the balances store.
			this.missing = res.missing ?? []
			this.bank = res.bank
			if (!this.missing.includes('cw20')) this.cw20 = res.cw20
			if (!this.missing.includes('evm')) this.evm = res.evm ?? []
			this.loaded = true
			this.error = ''
			const unknown = [...this.bank, ...this.cw20, ...this.evm].map((b) => b.denom).filter((d) => !tokens.byDenom[d])
			if (unknown.length) void resolveTokens(unknown)
		} catch (err) {
			if (id !== this.#request) return
			this.error = err instanceof Error ? err.message : 'Could not load balances.'
		}
		this.partial = false
		this.#answered = id
		this.#schedule()
	}

	/** Like the balances store: the bank's as soon as they're known, while #load() waits for all of them. */
	async #bankFirst(address: string, id: number) {
		const res = await apiGet<BalancesResponse>(`/tokens/balances/${address}?part=bank`).catch(() => undefined)
		if (!res || id !== this.#request || id === this.#answered) return
		this.bank = res.bank
		this.missing = ['cw20', 'evm']
		this.partial = this.loaded = true
	}

	// A hidden tab waits until it's visible again before asking.
	#schedule() {
		this.#timer = setTimeout(() => (document.visibilityState === 'visible' ? this.refresh() : this.#schedule()), POLL_MS)
	}
}
