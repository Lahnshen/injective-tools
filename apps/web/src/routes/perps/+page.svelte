<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte'
	import { MediaQuery } from 'svelte/reactivity'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import Chart, { type PriceLine } from '$lib/components/Chart.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import ChartIcon from '$lib/icons/stock-line.svelte'
	import { fmtPrice } from '$lib/format'
	import { AccountFeed } from '$lib/features/perps/account.svelte'
	import AccountSummary from '$lib/features/perps/components/AccountSummary.svelte'
	import AccountTabs from '$lib/features/perps/components/AccountTabs.svelte'
	import MarketBar from '$lib/features/perps/components/MarketBar.svelte'
	import OrderPanel from '$lib/features/perps/components/OrderPanel.svelte'
	import SidePanel, { type SideTab } from '$lib/features/perps/components/SidePanel.svelte'
	import StatusBar from '$lib/features/perps/components/StatusBar.svelte'
	import TriggerModal from '$lib/features/perps/components/TriggerModal.svelte'
	import { defaultMarket, fetchPerpMarkets, type PerpMarket } from '$lib/features/perps/markets'
	import { fromDec } from '$lib/features/perps/route'
	import { DEFAULT_SLIPPAGE_BPS } from '$lib/features/rfq/config'
	import { attach } from '$lib/features/rfq/desk.svelte'
	import { fresh, PricingFeed } from '$lib/features/rfq/pricing.svelte'
	import { fetchBook, type Book } from '$lib/features/trade/book'
	import { fetchCandles, RESOLUTIONS } from '$lib/features/trade/candles'
	import { perpUrl } from '$lib/features/trade/links'
	import { fetchSummaries, loadPerpStats, pairName, type PerpStats, type Summary } from '$lib/features/trade/markets'
	import { type BigNumber, unrealizedPnl } from '$lib/features/trade/math'
	import { defaultSubaccount } from '$lib/features/trade/orders'
	import type { Position } from '$lib/features/trade/positions'
	import { poll, withTimeout } from '$lib/poll'
	import { wallet } from '$lib/wallet/wallet.svelte'

	// Perpetuals: one market at a time (/perps?m=<marketId>), traded through TrueCurrent's RFQ makers where they quote it
	// and on Injective's orderbook otherwise (perps/route.ts). A terminal that fills the window, its panels divided by
	// hairlines: the market bar, the chart with the book beside it, the account's tables under them (their top edge drags),
	// the order form in its own column, a status line at the bottom. From 1024px the book is a tab over the chart; under
	// that (or under 720px high) it's one column that scrolls.
	// Polled while the tab is visible: 24h stats every 30 s, the market's funding and open interest every 15 s, the book
	// every 2 s while it shows (5 s while orders go there), trades every 3 s while they show, the account as
	// perps/account.svelte.ts says. RFQ prices stream for the open market and every market you hold.

	const full = new MediaQuery('(min-width: 80rem) and (min-height: 45rem)')
	const fixed = new MediaQuery('(min-width: 64rem) and (min-height: 45rem)')

	/** undefined until they're in. */
	let loaded = $state.raw<PerpMarket[]>()
	const markets = $derived(loaded ?? [])
	let rfqFailed = $state(false)
	let marketsError = $state('')
	let summaries = $state.raw<Record<string, Summary>>({})
	let summariesFailed = $state(false)

	const byId = $derived(new Map(markets.map((m) => [m.id, m])))
	const market = $derived(byId.get(page.url.searchParams.get('m') ?? '') ?? defaultMarket(markets, summaries))

	async function loadMarkets() {
		marketsError = ''
		try {
			;({ markets: loaded, rfqFailed } = await fetchPerpMarkets())
		} catch (err) {
			marketsError = err instanceof Error ? err.message : 'The request failed.'
		}
	}
	onMount(() => void loadMarkets())

	$effect(() =>
		poll(async () => {
			try {
				summaries = await fetchSummaries(undefined, ['perp'])
				summariesFailed = false
			} catch {
				summariesFailed = true
			}
		}, 30_000),
	)

	function select(id: string) {
		void goto(perpUrl(id), { replace: true, reset: false })
	}

	// --- Funding, open interest, the chain's mark (15 s) ---
	let stats = $state.raw<PerpStats>({})
	let statsPending = $state(true)
	$effect(() => {
		const m = market
		stats = {}
		statsPending = true
		if (!m) return
		let alive = true
		const stop = poll(async () => {
			await loadPerpStats(m, (figures) => alive && (stats = { ...stats, ...figures }))
			if (alive) statsPending = false
		}, 15_000)
		return () => {
			alive = false
			stop()
		}
	})
	const statsFailed = $derived(!statsPending && !stats.markPrice && !stats.fundingRate && !stats.openInterest)

	// --- The account: one-click trading (TakerStream, session), positions, orders, history ---
	const address = $derived(wallet.injectiveAddress)
	$effect(() => attach(address))
	onDestroy(() => attach(undefined))

	const account = new AccountFeed()
	$effect(() => {
		const user = address
		const map = byId
		untrack(() => account.watch(user, map))
	})
	onDestroy(() => account.destroy())

	// --- RFQ prices: the open market and every position's market TrueCurrent quotes ---
	const feed = new PricingFeed()
	$effect(() => {
		const ids = [market, ...(account.positions ?? []).map((p) => byId.get(p.market.id))].filter((m) => m?.rfq).map((m) => m!.id)
		untrack(() => feed.watch(ids))
	})
	onDestroy(() => feed.destroy())

	// Prices older than a minute (a tab that slept) aren't used: the clock below re-checks them.
	let now = $state(Date.now())
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 5000)
		return () => clearInterval(timer)
	})
	const pricingOf = (id: string) => fresh(feed.prices.get(id), now)

	/** TrueCurrent's mark for a market it prices, else undefined. */
	function rfqMark(id: string) {
		const pricing = pricingOf(id)
		return pricing && pricing.mark > 0n ? fromDec(pricing.mark) : undefined
	}
	const mark = $derived(market ? (rfqMark(market.id) ?? stats.markPrice) : undefined)

	// Positions as the page shows them: at TrueCurrent's mark where its feed is live (what an RFQ close would trade
	// near), else the indexer's.
	const positions = $derived(
		account.positions?.map((p) => {
			const m = rfqMark(p.market.id)
			return m ? { ...p, mark: m, pnl: unrealizedPnl(p.isLong, p.entry, m, p.quantity) } : p
		}),
	)
	/** The position the order form trades against: this market, default subaccount (where RFQ and the form trade). */
	const position = $derived(market && address ? positions?.find((p) => p.market.id === market.id && p.subaccountId === defaultSubaccount(address)) : undefined)

	// Entry and liquidation of the position here, its take profit and stop loss, and open orders on this market.
	const chartLines = $derived.by((): PriceLine[] => {
		if (!market) return []
		const lines: PriceLine[] = []
		if (position) {
			lines.push({ price: position.entry.toNumber(), title: 'Entry', tone: 'muted' })
			if (position.liquidation.gt(0)) lines.push({ price: position.liquidation.toNumber(), title: 'Liq.', tone: 'warning' })
		}
		for (const t of account.triggers ?? []) if (t.market.id === market.id) lines.push({ price: t.triggerPrice.toNumber(), title: t.kind === 'tp' ? 'TP' : 'SL', tone: 'muted' })
		for (const o of account.orders ?? []) if (o.market.id === market.id) lines.push({ price: o.price.toNumber(), title: o.side === 'buy' ? 'Buy' : 'Sell', tone: 'muted' })
		return lines
	})

	let slippageBps = $state(DEFAULT_SLIPPAGE_BPS)

	// --- The side panel's tab and the book ---
	let sideTab = $state<SideTab>('makers')
	/** Where the book is a tab over the chart. */
	let stackTab = $state<SideTab>('chart')
	const shownTab = $derived(full.current ? sideTab : stackTab)
	let wantsBook = $state(false)
	let book = $state.raw<Book>()
	let bookError = $state('')
	let bookAttempt = $state(0)
	const bookEvery = $derived(shownTab === 'book' ? 2000 : wantsBook ? 5000 : 0)
	$effect(() => {
		const m = market
		const every = bookEvery
		void bookAttempt
		if (!m || !every) return
		let alive = true
		const stop = poll(async () => {
			try {
				const next = await withTimeout(fetchBook(m), 10_000)
				if (!alive) return
				book = next
				bookError = ''
			} catch (err) {
				if (alive) bookError = err instanceof Error ? err.message : 'The request failed.'
			}
		}, every)
		return () => {
			alive = false
			stop()
		}
	})
	let tradesOk = $state(true)
	const live = $derived(!(market?.rfq && feed.error) && !summariesFailed && !statsFailed && !(bookEvery && bookError) && (shownTab !== 'trades' || tradesOk))

	/** A level clicked in the book, for the order form. */
	let pick = $state<{ price: BigNumber }>()

	// --- Take profit / stop loss ---
	let triggersOpen = $state(false)
	let triggersFor = $state<Position>()
	function protect(p: Position) {
		triggersFor = p
		triggersOpen = true
	}
	// The dialog follows the position's latest figures while it's open.
	const triggersPosition = $derived(triggersFor && (positions?.find((p) => p.market.id === triggersFor!.market.id && p.subaccountId === triggersFor!.subaccountId) ?? triggersFor))

	// --- The chart's timeframe, kept in this browser ---
	const RESOLUTION_KEY = 'hub-perps-resolution'
	const resolution = (() => {
		try {
			const saved = localStorage.getItem(RESOLUTION_KEY)
			if (saved && RESOLUTIONS.some((r) => r.value === saved)) return saved
		} catch {
			// Storage blocked: 15 minutes.
		}
		return '15'
	})()
	function rememberTimeframe(chosen: string) {
		try {
			localStorage.setItem(RESOLUTION_KEY, chosen)
		} catch {
			// Storage blocked: it's kept for this visit.
		}
	}

	// --- The tables' height: their top edge drags (9–28rem), kept in this browser ---
	const TABLES_KEY = 'hub-perps-tables'
	let tablesRem = $state(15)
	try {
		const saved = Number(localStorage.getItem(TABLES_KEY))
		if (saved >= 9 && saved <= 28) tablesRem = saved
	} catch {
		// Storage blocked: the default.
	}
	const setTables = (rem: number) => {
		tablesRem = Math.round(Math.max(9, Math.min(28, rem)) * 4) / 4
		try {
			localStorage.setItem(TABLES_KEY, String(tablesRem))
		} catch {
			// Kept for this visit.
		}
	}
	let drag: { y: number; rem: number } | undefined
	function dragStart(event: PointerEvent) {
		drag = { y: event.clientY, rem: tablesRem }
		;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
	}
	function dragMove(event: PointerEvent) {
		if (drag) setTables(drag.rem + (drag.y - event.clientY) / 16)
	}

	const title = $derived(market ? `${mark ? `${fmtPrice(mark.toNumber())} ` : ''}${pairName(market)}` : 'Perps')
</script>

<svelte:head><title>{title} · Injective Tools</title></svelte:head>

<h1 class="sr-only">Perps</h1>

{#snippet chart(m: PerpMarket)}
	<Chart source={m.id} load={(r) => fetchCandles(m.id, r)} intervals={RESOLUTIONS} start={resolution} oninterval={rememberTimeframe} label="{pairName(m)} price chart" lines={chartLines} class="h-full" />
{/snippet}

{#snippet side(m: PerpMarket, withChart: boolean)}
	{#snippet chartTab()}{@render chart(m)}{/snippet}
	<SidePanel
		market={m}
		bind:tab={() => (withChart ? stackTab : sideTab), (v) => (withChart ? (stackTab = v) : (sideTab = v))}
		chart={withChart ? chartTab : undefined}
		{book}
		{bookError}
		{mark}
		pricing={pricingOf(m.id)}
		pricingFailed={!!feed.error}
		onpick={(price) => (pick = { price })}
		onbookretry={() => bookAttempt++}
		ontradesstatus={(ok) => (tradesOk = ok)}
	/>
{/snippet}

{#snippet form(m: PerpMarket)}
	<div class="flex min-h-full flex-col">
		<OrderPanel
			market={m}
			pricing={pricingOf(m.id)}
			mark={stats.markPrice}
			{position}
			{book}
			bind:wantsBook
			{pick}
			{rfqFailed}
			priceError={m.rfq ? feed.error : ''}
			bind:slippageBps
			ontraded={() => account.refresh()}
			onretry={loadMarkets}
			onprotect={protect}
		/>
		<div class="mt-auto">
			<AccountSummary {markets} {positions} orders={account.orders} failed={!!account.errors.positions} />
		</div>
	</div>
{/snippet}

{#snippet tables()}
	<AccountTabs
		{address}
		markets={byId}
		{positions}
		orders={account.orders}
		triggers={account.triggers}
		fills={account.fills}
		funding={account.funding}
		errors={account.errors}
		{pricingOf}
		{slippageBps}
		onchange={() => account.refresh()}
		onretry={() => account.retry()}
		ontriggers={protect}
	/>
{/snippet}

{#if marketsError && !loaded}
	<div class="p-3"><LoadError class="surface" what="the markets" error={marketsError} onretry={loadMarkets} /></div>
{:else if loaded && !market}
	<div class="p-3"><div class="surface"><EmptyState icon={ChartIcon} title="No markets are trading" /></div></div>
{:else if fixed.current}
	<div
		class="bg-border grid h-svh gap-px overflow-hidden"
		style:grid-template-columns={full.current ? 'minmax(0,1fr) 17.5rem 19rem' : 'minmax(0,1fr) 19rem'}
		style:grid-template-rows="2.75rem minmax(0,1fr) {tablesRem}rem 1.75rem"
		style:grid-template-areas={full.current ? `'bar bar form' 'chart book form' 'tables tables form' 'status status status'` : `'bar form' 'chart form' 'tables form' 'status status'`}
		aria-busy={!market}
	>
		<div class="bg-card min-w-0 [grid-area:bar]">
			{#if market}
				<MarketBar {market} {markets} {summaries} {stats} pending={statsPending} {mark} onselect={select} />
			{:else}
				<div class="flex h-11 items-center gap-5 px-3"><span class="skeleton h-5 w-36 rounded-sm"></span><span class="skeleton h-5 w-24 rounded-sm"></span><span class="skeleton h-5 w-72 rounded-sm"></span></div>
			{/if}
		</div>
		<div class="bg-card min-h-0 min-w-0 [grid-area:chart]">
			{#if !market}<div class="size-full p-3"><span class="skeleton block size-full rounded-sm"></span></div>
			{:else if full.current}{@render chart(market)}
			{:else}{@render side(market, true)}{/if}
		</div>
		{#if full.current}
			<div class="bg-card min-h-0 min-w-0 [grid-area:book]">
				{#if market}{@render side(market, false)}{:else}<div class="size-full p-3"><span class="skeleton block size-full rounded-sm"></span></div>{/if}
			</div>
		{/if}
		<div class="bg-card min-h-0 min-w-0 overflow-y-auto overscroll-contain [grid-area:form]">
			{#if market}{@render form(market)}{:else}<div class="flex flex-col gap-3 p-3">{#each { length: 5 } as _, i (i)}<span class="skeleton h-8 rounded-sm"></span>{/each}</div>{/if}
		</div>
		<div class="bg-card relative min-h-0 min-w-0 [grid-area:tables]">
			<!-- The top edge drags the tables taller or shorter; arrow keys do it too (a window splitter: a separator that takes focus). -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				class="hover:bg-foreground/20 active:bg-foreground/30 focus-visible:bg-ring absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize outline-none transition-colors duration-100"
				role="separator"
				aria-orientation="horizontal"
				aria-label="Height of the tables"
				aria-valuemin={9}
				aria-valuemax={28}
				aria-valuenow={tablesRem}
				tabindex="0"
				onpointerdown={dragStart}
				onpointermove={dragMove}
				onpointerup={() => (drag = undefined)}
				onkeydown={(e) => {
					if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
						e.preventDefault()
						setTables(tablesRem + (e.key === 'ArrowUp' ? 1 : -1))
					}
				}}
			></div>
			{@render tables()}
		</div>
		<div class="bg-card min-w-0 [grid-area:status]">
			<StatusBar {markets} {summaries} {live} />
		</div>
	</div>
{:else}
	<!-- One column that scrolls. -->
	<div class="bg-border flex flex-col gap-px" aria-busy={!market}>
		{#if market}
			<div class="bg-card min-w-0"><MarketBar {market} {markets} {summaries} {stats} pending={statsPending} {mark} onselect={select} /></div>
			<div class="bg-card h-[22rem] min-w-0">{@render side(market, true)}</div>
			<div class="bg-card min-w-0">{@render form(market)}</div>
			<div class="bg-card min-h-40 min-w-0">{@render tables()}</div>
		{:else}
			<div class="bg-card flex h-11 items-center gap-4 px-3"><span class="skeleton h-5 w-36 rounded-sm"></span><span class="skeleton h-5 w-20 rounded-sm"></span></div>
			<div class="bg-card h-[22rem] p-3"><span class="skeleton block size-full rounded-sm"></span></div>
			<div class="bg-card flex flex-col gap-3 p-3">{#each { length: 4 } as _, i (i)}<span class="skeleton h-8 rounded-sm"></span>{/each}</div>
		{/if}
	</div>
{/if}

{#if address}
	<TriggerModal bind:open={triggersOpen} position={triggersPosition} triggers={account.triggers ?? []} {slippageBps} {address} onsuccess={() => account.refresh()} />
{/if}
