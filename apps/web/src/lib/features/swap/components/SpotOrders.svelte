<script lang="ts">
	import HistoryIcon from '$lib/icons/history-line.svelte'
	import OrdersIcon from '$lib/icons/file-list-3-line.svelte'
	import { untrack } from 'svelte'
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtPrice } from '$lib/format'
	import MarketIcon from '$lib/features/trade/components/MarketIcon.svelte'
	import { fetchMarkets, pairName, type Market } from '$lib/features/trade/markets'
	import { cancelAllMsgs, cancelMsg, fetchFills, fetchOpenOrders, type AccountFill, type OpenOrder } from '$lib/features/trade/orders'
	import { afterTx, poll, withTimeout } from '$lib/poll'
	import { broadcast } from '$lib/injective/tx'

	// On the swap page when a wallet is connected: the account's open orders on Helix spot markets (with Cancel and
	// Cancel all) and its last 20 spot fills. Read from the indexer every 10 s while the tab is visible, and again 0, 1.5
	// and 4 s after a transaction (the indexer runs a block or two behind). Loaded with import() by the page.
	// Props: address (inj1…), reload (a counter the page bumps after a spot transaction), always (show it even without
	// open orders: the Limit tab; the Market tab shows it only while there are some).
	interface Props {
		address: string
		reload: number
		always: boolean
	}
	let { address, reload, always }: Props = $props()

	const POLL_MS = 10_000
	const TIMEOUT_MS = 15_000
	const FILLS = 20

	let view = $state('open')
	let orders = $state.raw<OpenOrder[]>()
	let fills = $state.raw<AccountFill[]>()
	let failed = $state(false)

	// The poll and the reloads after a transaction overlap and can resolve out of order: only the latest may write.
	let request = 0
	async function load(owner: string) {
		const id = ++request
		try {
			// One timeout over everything, the markets included: a hung request ends in the error line, not a skeleton.
			const [o, f] = await withTimeout(
				(async () => {
					// Spot only, markets, orders and fills: perps aren't listed here.
					const spot = new Map<string, Market>((await fetchMarkets(['spot'])).map((m) => [m.id, m]))
					return Promise.all([fetchOpenOrders(owner, spot, ['spot']), fetchFills(owner, spot, FILLS, ['spot'])])
				})(),
				TIMEOUT_MS,
			)
			if (id !== request || owner !== address) return
			orders = o
			fills = f
			failed = false
		} catch {
			if (id === request) failed = true
		}
	}

	$effect(() => {
		const owner = address
		untrack(() => {
			orders = undefined
			fills = undefined
			failed = false
		})
		return poll(() => load(owner), POLL_MS)
	})

	let stop = () => {}
	function reloadSoon() {
		const owner = address
		stop()
		stop = afterTx(() => load(owner))
	}
	$effect(() => {
		if (reload) untrack(reloadSoon)
	})
	$effect(() => () => stop())

	const shown = $derived(always || !!orders?.length)
	const list = $derived(view === 'open' ? orders : fills)

	const filled = (o: OpenOrder) => (o.quantity.gt(0) ? o.quantity.minus(o.unfilled).div(o.quantity).toNumber() : 0)
	/** The Limit tab on the order's pair, the way round the order trades. */
	const pairHref = (m: Market, side: 'buy' | 'sell') => {
		const [a, b] = side === 'buy' ? [m.quoteDenom, m.baseDenom ?? ''] : [m.baseDenom ?? '', m.quoteDenom]
		return `/swap?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}&tab=limit`
	}

	const th = 'h-8 px-3 text-xs font-normal first:pl-3 last:pr-3'
	const td = 'px-3 py-0 leading-4 first:pl-3 last:pr-3'
</script>

<!-- The pair (a link to the Limit tab on it) and the side, on one line; on a phone the figures follow the side. -->
{#snippet market(m: Market, side: 'buy' | 'sell', phoneLine: string)}
	<a href={pairHref(m, side)} class="group/market flex min-w-0 items-center gap-2">
		<MarketIcon market={m} />
		<span class="font-medium whitespace-nowrap group-hover/market:underline">{pairName(m)}</span>
		<Badge tone={side === 'buy' ? 'long' : 'short'}>{side === 'buy' ? 'Buy' : 'Sell'}</Badge>
		<span class="text-muted-foreground truncate text-xs sm:hidden">{phoneLine}</span>
	</a>
{/snippet}

{#if shown}
	<Section>
		{#snippet header()}
			<SegmentedTabs
				bind:value={view}
				size="text"
				label="Your spot orders"
				options={[
					{ value: 'open', label: 'Open orders', count: orders?.length || undefined },
					{ value: 'history', label: 'History' },
				]}
			/>
		{/snippet}
		{#snippet actions()}
			{#if view === 'open' && orders && orders.length > 1}
				<TxButton
					label="Cancel all"
					variant="ghost"
					size="xs"
					class="text-muted-foreground -mr-2"
					busyLabel="Cancelling…"
					successTitle="Orders cancelled"
					run={() => broadcast(cancelAllMsgs(orders ?? [], address))}
					onSuccess={reloadSoon}
				/>
			{/if}
		{/snippet}

		<!-- A failed refresh keeps what was loaded, under the line that says it may be out of date. -->
		{#if failed}
			<LoadError class={list?.length ? 'border-b' : ''} what={list ? 'your latest orders' : 'your orders'} onretry={() => load(address)} />
		{/if}
		{#if !list}
			{#if !failed}
				<div aria-busy="true" aria-label="Loading">
					{#each [0, 1, 2] as i (i)}
						<!-- As tall as a row: 33px with the border. -->
						<div class="flex h-[33px] items-center gap-3 border-b px-3 last:border-0">
							<span class="skeleton h-3 w-24 rounded"></span>
							<span class="skeleton ml-auto h-3 w-14 rounded"></span>
							<span class="skeleton h-3 w-12 rounded max-sm:hidden"></span>
						</div>
					{/each}
				</div>
			{/if}
		{:else if !list.length}
			<EmptyState icon={view === 'open' ? OrdersIcon : HistoryIcon} title={view === 'open' ? 'No open orders' : 'No spot trades yet'} />
		{:else if view === 'open' && orders}
			<table class="w-full">
				<thead>
					<tr class="text-muted-foreground border-b text-right">
						<th class={[th, 'text-left']}>Market</th>
						<th class={[th, 'max-sm:hidden']}>Price</th>
						<th class={[th, 'max-sm:hidden']}>Amount</th>
						<th class={[th, 'max-sm:hidden']}>Filled</th>
						<th class={[th, 'w-0']}><span class="sr-only">Cancel</span></th>
					</tr>
				</thead>
				<tbody>
					{#each orders as o (o.hash)}
						<tr class="group h-8 border-b text-right tabular-nums last:border-0">
							<td class={[td, 'text-left']}>
								{@render market(o.market, o.side, `${fmtAmount(o.quantity.toNumber())} at ${fmtPrice(o.price.toNumber())}`)}
							</td>
							<td class={[td, 'max-sm:hidden']}>{fmtPrice(o.price.toNumber())}</td>
							<td class={[td, 'max-sm:hidden']} title="{o.quantity.toFixed()} {o.market.baseSymbol}">{fmtAmount(o.quantity.toNumber())}</td>
							<td class={[td, 'max-sm:hidden']}>{fmtPct(filled(o), 0)}</td>
							<td class={[td, 'py-0']}>
								<TxButton label="Cancel" variant="row" size="xs" class="-mr-2" busyLabel="Cancelling…" successTitle="Order cancelled" run={() => broadcast(cancelMsg(o, address))} onSuccess={reloadSoon} />
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else if fills}
			<table class="w-full">
				<thead>
					<tr class="text-muted-foreground border-b text-right">
						<th class={[th, 'text-left']}>Market</th>
						<th class={[th, 'max-sm:hidden']}>Price</th>
						<th class={[th, 'max-sm:hidden']}>Amount</th>
						<th class={th}>Time</th>
					</tr>
				</thead>
				<tbody>
					{#each fills as f (f.id + f.market.id)}
						<tr class="h-8 border-b text-right tabular-nums last:border-0">
							<td class={[td, 'text-left']}>
								{@render market(f.market, f.side, `${fmtAmount(f.quantity.toNumber())} at ${fmtPrice(f.price.toNumber())}`)}
							</td>
							<td class={[td, 'max-sm:hidden']}>{fmtPrice(f.price.toNumber())}</td>
							<td class={[td, 'max-sm:hidden']} title="{f.quantity.toFixed()} {f.market.baseSymbol}">{fmtAmount(f.quantity.toNumber())}</td>
							<td class={[td, 'text-muted-foreground whitespace-nowrap']} title={fmtExactTime(f.at)}>{fmtDayTime(f.at)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</Section>
{/if}
