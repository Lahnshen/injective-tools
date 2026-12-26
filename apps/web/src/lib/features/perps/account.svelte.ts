// The connected account on the perps page: positions, open orders and take profit / stop loss orders every 10 s, fills and funding payments every 30 s,
// and all of them again 0, 1.5 and 4 s after a trade (the indexer follows the chain a block or two behind). Each list
// loads on its own, so a slow one never holds the others, and each has its own error.
import type { Market } from '$lib/features/trade/markets'
import { fetchFills, fetchOpenOrders, fetchTriggers, subaccountsOf, type AccountFill, type OpenOrder, type TriggerOrder } from '$lib/features/trade/orders'
import { afterTx, poll, withTimeout } from '$lib/poll'
import { fetchPositions, type Position } from '$lib/features/trade/positions'
import { fetchFundingPayments, type FundingPayment } from './funding'

// The indexer sometimes stalls a connection for 30 s: a list that hasn't come by then counts as failed.
const TIMEOUT = 12_000

type Kind = 'positions' | 'orders' | 'triggers' | 'fills' | 'funding'

export class AccountFeed {
	/** undefined until the first answer. */
	positions = $state.raw<Position[]>()
	orders = $state.raw<OpenOrder[]>()
	triggers = $state.raw<TriggerOrder[]>()
	fills = $state.raw<AccountFill[]>()
	funding = $state.raw<FundingPayment[]>()
	/** Why each list's last request failed, '' when it worked. */
	errors = $state<Record<Kind, string>>({ positions: '', orders: '', triggers: '', fills: '', funding: '' })

	private address: string | undefined
	private markets: Map<string, Market> | undefined
	private stops: (() => void)[] = []
	// Polls and refreshes overlap and can answer out of order: only the latest request of each kind may write.
	private requests: Record<Kind, number> = { positions: 0, orders: 0, triggers: 0, fills: 0, funding: 0 }

	/** Follows this account (perp markets only); undefined stops. The same address and map again changes nothing. */
	watch(address: string | undefined, markets: Map<string, Market>) {
		if (address === this.address && markets === this.markets) return
		this.stop()
		this.address = address
		this.markets = markets
		this.positions = this.orders = this.triggers = this.fills = this.funding = undefined
		this.errors = { positions: '', orders: '', triggers: '', fills: '', funding: '' }
		if (!address || !markets.size) return
		this.stops = [poll(() => this.loadTrading(), 10_000), poll(() => this.loadHistory(), 30_000)]
	}

	/** Reads everything again, after a transaction. */
	refresh() {
		const address = this.address
		if (!address) return
		afterTx(() => {
			if (address !== this.address) return
			void this.loadTrading()
			void this.loadHistory()
		})
	}

	/** Reads everything again now (Retry). */
	retry() {
		void this.loadTrading()
		void this.loadHistory()
	}

	destroy() {
		this.stop()
		this.address = this.markets = undefined
	}

	private stop() {
		for (const stop of this.stops) stop()
		this.stops = []
		for (const kind of Object.keys(this.requests) as Kind[]) this.requests[kind]++
	}

	private async loadTrading() {
		const { address, markets } = this
		if (!address || !markets) return
		await Promise.all([
			this.load('positions', () => fetchPositions(address, markets), (v) => (this.positions = v)),
			this.load('orders', () => fetchOpenOrders(address, markets, ['perp']), (v) => (this.orders = v)),
			this.load('triggers', () => fetchTriggers(address, markets), (v) => (this.triggers = v)),
		])
	}

	private async loadHistory() {
		const { address, markets } = this
		if (!address || !markets) return
		await Promise.all([
			this.load('fills', () => fetchFills(address, markets, 50, ['perp']), (v) => (this.fills = v)),
			this.load('funding', async () => fetchFundingPayments(await subaccountsOf(address), markets), (v) => (this.funding = v)),
		])
	}

	private async load<T>(kind: Kind, get: () => Promise<T>, set: (value: T) => void) {
		const request = ++this.requests[kind]
		try {
			const value = await withTimeout(get(), TIMEOUT)
			if (request !== this.requests[kind]) return
			set(value)
			this.errors[kind] = ''
		} catch (err) {
			if (request === this.requests[kind]) this.errors[kind] = err instanceof Error ? err.message : 'The request failed.'
		}
	}
}
