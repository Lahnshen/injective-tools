<script lang="ts">
	import LoadError from '$lib/components/LoadError.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPrice } from '$lib/format'
	import { str } from '$lib/features/rfq/decimal'
	import { desk, gasEnough } from '$lib/features/rfq/desk.svelte'
	import type { Pricing } from '$lib/features/rfq/pricing.svelte'
	import { describeFailure } from '$lib/features/rfq/status'
	import { fetchBook } from '$lib/features/trade/book'
	import AddMarginModal from '$lib/features/trade/components/AddMarginModal.svelte'
	import FillsTable from '$lib/features/trade/components/FillsTable.svelte'
	import OrdersTable from '$lib/features/trade/components/OrdersTable.svelte'
	import PositionsTable from '$lib/features/trade/components/PositionsTable.svelte'
	import type { BigNumber } from '$lib/features/trade/math'
	import { cancelAllMsgs, defaultSubaccount, type AccountFill, type OpenOrder, type TriggerOrder } from '$lib/features/trade/orders'
	import { cancelTriggerMsg } from '$lib/features/trade/triggers'
	import { withTimeout } from '$lib/poll'
	import type { Position } from '$lib/features/trade/positions'
	import { txUrl } from '$lib/injective/config'
	import { toastFailure } from '$lib/injective/failure'
	import { broadcast, TxUnconfirmed, UserRejected } from '$lib/injective/tx'
	import { connected, openWalletPicker } from '$lib/wallet/wallet.svelte'
	import { dismiss, toast, updateToast } from '$lib/stores/toasts.svelte'
	import type { FundingPayment } from '../funding'
	import type { PerpMarket } from '../markets'
	import { bookFill, bookMsg, placeOrder, routeFor, sizeText, type Ticket } from '../route'
	import FundingTable from './FundingTable.svelte'

	// The account's perps under the chart, in a panel of the terminal: text tabs for positions, open orders (TP / SL
	// included), trade history (orderbook and RFQ fills) and funding payments, with counts above 0; Close all or Cancel all
	// on the right when there's more than one. Close all sends a reduce-only market order for every position on the
	// orderbook, in one transaction the wallet signs. Close sends the whole position through RFQ when TrueCurrent quotes the
	// market and one-click trading is on, else as a reduce-only market order on the orderbook (the wallet signs); an RFQ
	// close no maker quotes offers the orderbook, never on its own. Limit close rests a reduce-only limit order on the
	// orderbook. Each list shows its own loading rows, or its failure with Retry.
	// Props: address?, markets (perp markets by id), positions/orders/triggers/fills/funding (undefined while loading),
	// errors (each list's last failure), pricingOf(id) (TrueCurrent's live pricing of a market), slippageBps, onchange()
	// (after a tx), onretry() (read the lists again), ontriggers(p) (open a position's TP / SL).
	interface Props {
		address: string | undefined
		markets: Map<string, PerpMarket>
		positions: Position[] | undefined
		orders: OpenOrder[] | undefined
		triggers: TriggerOrder[] | undefined
		fills: AccountFill[] | undefined
		funding: FundingPayment[] | undefined
		errors: Record<'positions' | 'orders' | 'triggers' | 'fills' | 'funding', string>
		pricingOf: (marketId: string) => Pricing | undefined
		slippageBps: number
		onchange: () => void
		onretry: () => void
		ontriggers: (p: Position) => void
	}
	let { address, markets, positions, orders, triggers, fills, funding, errors, pricingOf, slippageBps, onchange, onretry, ontriggers }: Props = $props()

	let tab = $state('positions')
	const count = (list: unknown[] | undefined) => (list?.length ? list.length : undefined)
	/** Open orders and TP / SL orders, once both are in (a list without one of them would be wrong). */
	const allOrders = $derived(orders && triggers ? [...orders, ...triggers] : undefined)
	const tabs = $derived([
		{ value: 'positions', label: 'Positions', count: count(positions) },
		{ value: 'orders', label: 'Orders', count: count(allOrders) },
		{ value: 'history', label: 'Trades' },
		{ value: 'funding', label: 'Funding' },
	])

	const WORDS = { positions: 'positions', orders: 'orders', history: 'trades', funding: 'funding payments' }
	const lists = $derived({ positions, orders: allOrders, history: fills, funding })
	const errorOf = $derived({ positions: errors.positions, orders: errors.orders || errors.triggers, history: errors.fills, funding: errors.funding })
	const shownError = $derived(lists[tab as keyof typeof lists]?.length ? errorOf[tab as keyof typeof errorOf] : '')

	// --- Closing ---
	let closing = $state<string>()
	/** An RFQ close no maker quoted: the orderbook, offered with its estimated price. */
	let offer = $state<{ ticket: Ticket; estimate?: { average: BigNumber; filled: boolean }; loading: boolean }>()
	let marginFor = $state<Position>()
	let addingMargin = $state(false)

	const keyOf = (p: Position) => `${p.subaccountId}:${p.market.id}`

	function closeTicket(p: Position, limit?: BigNumber): Ticket | undefined {
		const market = markets.get(p.market.id)
		if (!market || !address) return undefined
		const other = p.subaccountId !== defaultSubaccount(address)
		return {
			market,
			direction: p.isLong ? 'short' : 'long',
			type: limit ? 'limit' : 'market',
			quantity: p.quantity,
			limit,
			leverage: 1,
			slippageBps,
			reduceOnly: true,
			subaccountId: other ? p.subaccountId : undefined,
		}
	}

	async function run(p: Position, t: Ticket, route: 'rfq' | 'book') {
		if (!address || closing) return
		closing = keyOf(p)
		offer = undefined
		const title = t.type === 'limit' ? `Limit close ${t.market.baseSymbol} at ${fmtPrice(t.limit?.toNumber())}` : `Close ${t.market.baseSymbol} ${p.isLong ? 'long' : 'short'}`
		const id = toast({ kind: 'pending', title, body: route === 'rfq' ? 'Requesting quotes…' : 'Preparing the order…' })
		try {
			const placed = await placeOrder(t, { address, route, pricing: pricingOf(t.market.id), mark: p.mark, onProgress: (body) => updateToast(id, { kind: 'pending', title, body }) })
			if (placed.kind === 'no-quotes') {
				dismiss(id)
				offer = { ticket: t, loading: true }
				void estimateOnBook(t)
				return
			}
			if (placed.kind === 'filled') {
				const all = str(placed.fill.quantity) === placed.requested
				updateToast(id, { kind: 'success', title: all ? 'Position closed' : 'Position partly closed', body: `${str(placed.fill.quantity)} of ${placed.requested} ${t.market.baseSymbol} through RFQ`, href: txUrl(placed.txHash) })
			} else {
				updateToast(id, { kind: 'success', title: t.type === 'limit' ? 'Limit close placed' : 'Close order sent', body: `${sizeText(t)} on the orderbook`, href: txUrl(placed.txHash) })
			}
			onchange()
		} catch (err) {
			if (err instanceof UserRejected || err instanceof TxUnconfirmed) return toastFailure(title, err, id)
			const f = describeFailure(err)
			updateToast(id, { kind: 'error', title: `${title} failed`, body: [f.message, f.raw !== f.message ? f.raw : undefined, f.hint].filter(Boolean).join(' '), href: f.txHash ? txUrl(f.txHash) : undefined }, 12_000)
		} finally {
			closing = undefined
		}
	}

	function close(p: Position) {
		const t = closeTicket(p)
		// RFQ needs one-click trading on: without it the close goes to the orderbook, where the wallet signs it.
		if (t) void run(p, t, routeFor(t.market, { subaccountId: t.subaccountId, forceBook: !desk.session || !gasEnough() }))
	}

	function limitClose(p: Position, price: BigNumber) {
		const t = closeTicket(p, price)
		if (t) void run(p, t, 'book')
	}

	async function estimateOnBook(t: Ticket) {
		try {
			const fill = bookFill(await withTimeout(fetchBook(t.market), 10_000), t)
			if (offer?.ticket === t) offer = { ticket: t, estimate: fill && { average: fill.average, filled: fill.filled }, loading: false }
		} catch {
			if (offer?.ticket === t) offer = { ticket: t, loading: false }
		}
	}

	function useBook() {
		const t = offer?.ticket
		const p = t && address && positions?.find((x) => x.market.id === t.market.id && x.subaccountId === (t.subaccountId ?? defaultSubaccount(address)))
		if (t && p) void run(p, t, 'book')
	}
	/** Every position closed at the market on the orderbook, in one transaction (positions under the minimum are left). */
	async function closeAll() {
		if (!address || !positions) throw new Error('Connect a wallet first.')
		const tickets = positions.filter((p) => !p.quantity.times(p.mark).lt(p.market.minNotional)).map((p) => ({ p, t: closeTicket(p) }))
		const msgs = await Promise.all(tickets.map(({ p, t }) => (t ? bookMsg(t, address, p.mark) : Promise.reject(new Error('Unknown market.')))))
		return broadcast(msgs)
	}

	/** Every open order and TP / SL order cancelled, in one transaction. */
	function cancelAll() {
		if (!address) throw new Error('Connect a wallet first.')
		const ref = (t: TriggerOrder) => ({ hash: t.hash, marketId: t.market.id, subaccountId: t.subaccountId })
		return broadcast([...cancelAllMsgs(orders ?? [], address), ...(triggers ?? []).map((t) => cancelTriggerMsg(ref(t), address))])
	}
</script>

{#snippet state(list: unknown[] | undefined, error: string, empty: string)}
	{#if error && !list}
		<LoadError what="your {WORDS[tab as keyof typeof WORDS]}" {error} {onretry} />
	{:else if !list}
		<!-- Rows as tall as the real ones. -->
		<div class="flex flex-col" aria-busy="true">
			{#each { length: 3 } as _, i (i)}<div class="flex h-8 items-center border-b px-3 last:border-0"><span class="skeleton h-3 w-full rounded-sm"></span></div>{/each}
		</div>
	{:else}
		<p class="text-muted-foreground flex h-16 items-center justify-center text-xs">{empty}</p>
	{/if}
{/snippet}

<section class="flex h-full min-h-0 flex-col" aria-label="Your perps">
	<div class="flex h-9 shrink-0 items-stretch justify-between gap-3 border-b px-3">
		<SegmentedTabs bind:value={tab} options={tabs} label="Your perps" size="text" class="min-w-0" />
		<div class="flex shrink-0 items-center">
			{#if address && tab === 'positions' && positions && positions.length > 1}
				<TxButton label="Close all" variant="ghost" size="xs" class="text-muted-foreground -mr-2" successTitle="Positions closed" disabled={desk.busy || !!closing} run={closeAll} onSuccess={onchange} />
			{:else if address && tab === 'orders' && allOrders && allOrders.length > 1}
				<TxButton label="Cancel all" variant="ghost" size="xs" class="text-muted-foreground -mr-2" successTitle="Orders cancelled" run={cancelAll} onSuccess={onchange} />
			{/if}
		</div>
	</div>

	{#if !connected() || !address}
		<!-- One line: the order form has the main Connect button. -->
		<div class="flex h-24 items-center justify-center gap-3 px-3 text-xs">
			<span class="text-muted-foreground">Connect a wallet to see your positions</span>
			<Button variant="outline" size="xs" onclick={openWalletPicker}>Connect wallet</Button>
		</div>
	{:else}
		{#if offer && tab === 'positions'}
			{@const t = offer.ticket}
			<div class="flex shrink-0 flex-col gap-2 border-b px-3 py-2 text-xs sm:flex-row sm:items-center" role="status">
				<p class="min-w-0 flex-1">
					No maker quoted {sizeText(t)}.
					<span class="text-muted-foreground tabular-nums">
						{#if offer.loading}
							Reading the orderbook…
						{:else if offer.estimate}
							The orderbook closes it near {fmtPrice(offer.estimate.average.toNumber())}{offer.estimate.filled ? '' : ', maybe not all of it'}; your wallet signs.
						{:else}
							No {t.direction === 'long' ? 'sellers' : 'buyers'} on the orderbook now.
						{/if}
					</span>
				</p>
				<div class="flex shrink-0 gap-1.5">
					<Button size="xs" variant="outline" disabled={offer.loading || !offer.estimate || !!closing} onclick={useBook}>Use the orderbook</Button>
					<Button size="xs" variant="ghost" class="text-muted-foreground" onclick={() => (offer = undefined)}>Dismiss</Button>
				</div>
			</div>
		{/if}

		<!-- @container: the tables drop columns by the room they have. relative: their sr-only labels stay inside. -->
		<div class="@container relative min-h-0 flex-1 overflow-auto overscroll-contain">
			{#if tab === 'positions'}
				{#if positions?.length}
					<PositionsTable
						{positions}
						triggers={triggers ?? []}
						{closing}
						disabled={desk.busy}
						onclose={close}
						onlimitclose={limitClose}
						onaddmargin={(p) => {
							marginFor = p
							addingMargin = true
						}}
						{ontriggers}
					/>
				{:else}
					{@render state(positions, errors.positions, 'No open positions')}
				{/if}
			{:else if tab === 'orders'}
				{#if allOrders?.length}
					<OrdersTable orders={orders ?? []} triggers={triggers ?? []} {address} {onchange} />
				{:else}
					{@render state(allOrders, errors.orders || errors.triggers, 'No open orders')}
				{/if}
			{:else if tab === 'history'}
				{#if fills?.length}
					<FillsTable {fills} />
				{:else}
					{@render state(fills, errors.fills, 'No trades yet')}
				{/if}
			{:else if funding?.length}
				<FundingTable payments={funding} />
			{:else}
				{@render state(funding, errors.funding, 'No funding payments')}
			{/if}
			{#if shownError}
				<!-- The list on screen is the last one that came. -->
				<LoadError what="your latest {WORDS[tab as keyof typeof WORDS]}" error={shownError} {onretry} class="border-t" />
			{/if}
		</div>

		<AddMarginModal bind:open={addingMargin} position={marginFor} {address} onsuccess={onchange} />
	{/if}
</section>
