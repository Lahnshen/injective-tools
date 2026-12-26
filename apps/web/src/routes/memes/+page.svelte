<script lang="ts">
	// Meme coins on sprout.fun and runup.fun, from /api/memes (apps/api/src/routes/memes.ts): the biggest (or today's most
	// traded) coins on cards, the latest trades on one line, then every coin in a grid or a table, read again every 20 s.
	// Tab, launchpad and search live in the URL; grid or table is remembered in this browser.
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import GridIcon from '$lib/icons/layout-grid-line.svelte'
	import ListIcon from '$lib/icons/list-unordered.svelte'
	import RocketIcon from '$lib/icons/rocket-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/svelte/select'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { buttonVariants } from '$lib/components/ui/button'
	import CoinCard from '$lib/features/memes/CoinCard.svelte'
	import CoinTable from '$lib/features/memes/CoinTable.svelte'
	import { loadLaunches, loadRecentTrades, type LaunchPage } from '$lib/features/memes/data'
	import LeaderCard from '$lib/features/memes/LeaderCard.svelte'
	import { biggest, changes, DAY_MS, tradedTodayLeaders } from '$lib/features/memes/list'
	import TradeTicker from '$lib/features/memes/TradeTicker.svelte'
	import type { ListPhase, ListSort, ListSource, MemeLaunch } from '$lib/features/memes/types'
	import { ms } from '$lib/motion'
	import { poll } from '$lib/poll'
	import { resource } from '$lib/resource.svelte'
	import { cn } from '$lib/utils'

	type Tab = 'new' | 'top' | 'graduating' | 'graduated'
	const TABS: { value: Tab; label: string; sort: ListSort; phase?: ListPhase }[] = [
		{ value: 'new', label: 'New', sort: 'newest' },
		{ value: 'top', label: 'Top', sort: 'mcap' },
		{ value: 'graduating', label: 'Graduating', sort: 'graduating' },
		{ value: 'graduated', label: 'Graduated', sort: 'mcap', phase: 'graduated' },
	]
	const SOURCES: { value: ListSource; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'sprout', label: 'sprout.fun' },
		{ value: 'runup', label: 'runup.fun' },
	]
	const DEFAULT_TAB: Tab = 'top'
	const PAGE = 24
	const LEADERS = 5
	/** At least this many coins traded today before "Traded today" is offered. */
	const TRADED_MIN = 3
	const VIEW_KEY = 'memes:view'

	const params = $derived(page.url.searchParams)
	const tab = $derived(TABS.find((t) => t.value === params.get('tab')) ?? TABS.find((t) => t.value === DEFAULT_TAB)!)
	const source = $derived(SOURCES.find((s) => s.value === params.get('source'))?.value ?? 'all')
	const q = $derived(params.get('q') ?? '')

	let search = $state(page.url.searchParams.get('q') ?? '')
	let now = $state(Date.now())
	$effect(() => poll(async () => void (now = Date.now()), 15_000))

	function setParam(key: string, value: string, fallback: string) {
		const url = new URL(page.url.href)
		if (value === fallback) url.searchParams.delete(key)
		else url.searchParams.set(key, value)
		void goto(url, { replace: true, reset: false })
	}

	// Typing updates the URL after a pause; the URL drives the list.
	$effect(() => {
		const text = search.trim()
		if (text === q) return
		const timer = setTimeout(() => setParam('q', text, ''), 300)
		return () => clearTimeout(timer)
	})

	// --- grid or table, remembered here (browser storage may be refused: then it's the grid each time) ---

	let view = $state<'grid' | 'table'>('grid')
	try {
		if (localStorage.getItem(VIEW_KEY) === 'table') view = 'table'
	} catch {
		// No storage: the grid.
	}
	function setView(next: 'grid' | 'table') {
		view = next
		try {
			localStorage.setItem(VIEW_KEY, next)
		} catch {
			// Not remembered, still switched.
		}
	}

	// --- the leaders: the biggest, or today's most traded, read with the launchpad chosen ---

	const leaders = resource(
		() => `memes:leaders:${source}`,
		async (signal) => {
			const [top, traded] = await Promise.all([
				loadLaunches({ source, sort: 'mcap', q: '', limit: 50 }, signal),
				loadLaunches({ source, sort: 'volume', q: '', limit: 50 }, signal),
			])
			return [...top.items, ...traded.items]
		},
		{ every: 60_000 },
	)
	let leaderMode = $state<'biggest' | 'traded'>('biggest')
	const big = $derived(leaders.value ? biggest(leaders.value, LEADERS) : undefined)
	const traded = $derived(leaders.value ? tradedTodayLeaders(leaders.value, now, LEADERS) : [])
	const offerTraded = $derived(traded.length >= TRADED_MIN)
	const shownLeaders = $derived(leaderMode === 'traded' && offerTraded ? traded : big)

	// --- the latest trades (sprout.fun's), every 15 s; the line shows while the newest is under a day old ---

	const ticker = resource(() => (source === 'runup' ? undefined : 'memes:ticker'), (signal) => loadRecentTrades(20, signal), { every: 15_000 })
	const tickerOn = $derived(!!ticker.value?.length && now - ticker.value[0].time * 1000 < DAY_MS)
	/** Before the first answer the line keeps its place, so the list doesn't jump when it comes. */
	const tickerPending = $derived(source !== 'runup' && ticker.value === undefined && !ticker.error)

	// --- every coin: the first page read again every 20 s, more pages added below it ---

	const listKey = $derived(`${source}|${tab.value}|${q}`)
	const first = resource(
		() => `memes:list:${listKey}`,
		(signal) => loadLaunches({ source, sort: tab.sort, phase: tab.phase, q, limit: PAGE }, signal),
		{ every: 20_000 },
	)

	/** What the list shows: held while the pointer is on it, so nothing moves under it. */
	let hovering = $state(false)
	let held = $state.raw<{ key: string; page: LaunchPage }>()
	let fresh = $state.raw(new Set<string>())
	let moves = $state.raw(new Map<string, 'up' | 'down'>())
	$effect(() => {
		const value = first.value
		const key = listKey
		if (!value) {
			held = undefined
			return
		}
		if (held?.key === key && (hovering || held.page === value)) return
		const c = changes(held?.key === key ? held.page.items : undefined, value.items)
		fresh = c.fresh
		moves = c.moves
		held = { key, page: value }
	})

	let extra = $state.raw<{ key: string; items: MemeLaunch[]; cursor: string | null }>()
	let loadingMore = $state(false)
	let moreError = $state('')
	const firstItems = $derived(held?.key === listKey ? held.page.items : [])
	const items = $derived.by(() => {
		if (extra?.key !== listKey) return firstItems
		const seen = new Set(firstItems.map((l) => l.id))
		return [...firstItems, ...extra.items.filter((l) => !seen.has(l.id))]
	})
	const cursor = $derived(extra?.key === listKey ? extra.cursor : held?.key === listKey ? held.page.cursor : null)

	async function more() {
		if (!cursor || loadingMore) return
		const key = listKey
		loadingMore = true
		moreError = ''
		try {
			const res = await loadLaunches({ source, sort: tab.sort, phase: tab.phase, q, limit: PAGE, cursor })
			if (key !== listKey) return
			const before = extra?.key === key ? extra.items : []
			extra = { key, items: [...before, ...res.items], cursor: res.cursor }
		} catch (err) {
			if (key === listKey) moreError = err instanceof Error ? err.message : 'Could not load more coins.'
		} finally {
			loadingMore = false
		}
	}

	const listLoading = $derived(!held || held.key !== listKey)
</script>

<svelte:head><title>Meme coins · Injective Tools</title></svelte:head>

{#snippet bar()}
	<!-- A search form: on a phone the header gives it the whole line. -->
	<form role="search" class="flex w-full min-w-0 items-center gap-2" onsubmit={(e) => e.preventDefault()}>
		<!-- type=search: the browser's clear button, and Escape clears it. -->
		<SearchField bind:value={search} type="search" placeholder="Name, symbol or address" label="Search coins" size="sm" class="min-w-0 flex-1 sm:w-56 sm:flex-none" />
		<Select
			items={SOURCES}
			value={source}
			onValueChange={(next) => {
				if (typeof next === 'string') setParam('source', next, 'all')
			}}
		>
			<SelectTrigger aria-label="Launchpad" class={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 w-auto min-w-0 gap-1 px-2.5 text-xs font-normal')}>
				<SelectValue />
				<ChevronDownIcon class="size-3.5" aria-hidden="true" />
			</SelectTrigger>
			<SelectContent sideOffset={4} align="end" class="overlay min-w-36 overflow-hidden p-0">
				<SelectList class="p-1">
					{#each SOURCES as item (item.value)}
						<SelectItem value={item.value} label={item.label} class="data-highlighted:bg-muted flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none">
							<span class="flex-1">{item.label}</span>
							<SelectItemIndicator class="w-3.5 shrink-0"><CheckIcon class="size-3.5" aria-hidden="true" /></SelectItemIndicator>
						</SelectItem>
					{/each}
				</SelectList>
			</SelectContent>
		</Select>
	</form>
{/snippet}

<PageHeader title="Meme coins" actions={bar} />

<div class="mx-auto flex w-full max-w-7xl flex-col gap-3">
	<!-- 1. The leaders. -->
	<section aria-label={leaderMode === 'traded' && offerTraded ? 'Traded today' : 'Biggest coins'} class="flex min-w-0 flex-col gap-2">
		<div class="flex h-4 items-center gap-3 text-xs leading-4">
			{#if offerTraded}
				{#each [{ value: 'biggest', label: 'Biggest' }, { value: 'traded', label: 'Traded today' }] as const as m (m.value)}
					<button
						type="button"
						class={['focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2', leaderMode === m.value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground']}
						aria-pressed={leaderMode === m.value}
						onclick={() => (leaderMode = m.value)}>{m.label}</button
					>
				{/each}
			{:else}
				<span class="text-muted-foreground">Biggest</span>
			{/if}
		</div>
		{#if leaders.error && !leaders.value}
			<div class="surface"><LoadError what="the biggest coins" error={leaders.error} onretry={() => leaders.refresh()} /></div>
		{:else}
			<div class="max-lg:fade-x -mx-3 flex gap-3 overflow-x-auto px-3 [scrollbar-width:none] md:-mx-4 md:px-4 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
				{#if shownLeaders}
					{#each shownLeaders as launch (launch.id)}
						<div class="w-60 shrink-0 lg:w-auto" animate:flip={{ duration: ms(250) }}><LeaderCard {launch} /></div>
					{/each}
				{:else}
					{#each { length: LEADERS }, i (i)}
						<div class="surface w-60 shrink-0 overflow-hidden lg:w-auto" aria-hidden="true">
							<span class="skeleton block aspect-[4/3] w-full rounded-none"></span>
							<span class="flex flex-col gap-1 px-3 py-2">
								<span class="flex h-5 items-center"><span class="skeleton h-3.5 w-24 rounded"></span></span>
								<span class="flex h-6 items-center"><span class="skeleton h-4 w-20 rounded"></span></span>
							</span>
						</div>
					{/each}
				{/if}
			</div>
		{/if}
	</section>

	<!-- 2. The latest trades. -->
	{#if tickerOn && ticker.value}
		<TradeTicker trades={ticker.value} {now} />
	{:else if tickerPending}
		<div class="h-7" aria-hidden="true"></div>
	{/if}

	<!-- 3. Every coin. -->
	<div class="flex min-w-0 flex-col gap-3">
		<div class="flex h-9 min-w-0 items-center gap-3">
			<SegmentedTabs value={tab.value} options={TABS} label="Which coins" size="text" class="min-w-0 flex-1" onchange={(v) => setParam('tab', v, DEFAULT_TAB)} />
			<div class="flex shrink-0 items-center gap-0.5" role="group" aria-label="Show as">
				{#each [{ value: 'grid', label: 'Grid', Icon: GridIcon }, { value: 'table', label: 'Table', Icon: ListIcon }] as const as v (v.value)}
					<button
						type="button"
						class={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), view === v.value ? 'bg-foreground/[0.07] text-foreground' : 'text-muted-foreground')}
						aria-label={v.label}
						title={v.label}
						aria-pressed={view === v.value}
						onclick={() => setView(v.value)}><v.Icon class="size-4" aria-hidden="true" /></button
					>
				{/each}
			</div>
		</div>

		<div role="region" aria-label="Coins" onpointerenter={() => (hovering = true)} onpointerleave={() => (hovering = false)}>
			{#if first.error && listLoading}
				<div class="surface"><LoadError what="the coins" error={first.error} onretry={() => first.refresh()} /></div>
			{:else if listLoading}
				<!-- The list's shape while the first page comes. -->
				{#if view === 'grid'}
					<div class="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3" aria-busy="true" aria-label="Loading coins">
						{#each { length: 12 }, i (i)}
							<div class="surface flex h-28 overflow-hidden">
								<span class="skeleton size-28 shrink-0 rounded-none"></span>
								<span class="flex flex-1 flex-col gap-2 px-3 py-3">
									<span class="skeleton h-3 w-16 rounded"></span>
									<span class="skeleton h-3 w-24 rounded"></span>
									<span class="skeleton h-3 w-14 rounded"></span>
									<span class="skeleton mt-auto h-[3px] w-full rounded-none"></span>
								</span>
							</div>
						{/each}
					</div>
				{:else}
					<div class="surface overflow-hidden" aria-busy="true" aria-label="Loading coins">
						<div class="bg-band h-8 border-b"></div>
						{#each { length: 10 }, i (i)}
							<div class="flex h-11 items-center gap-2.5 border-b px-3 last:border-0">
								<span class="skeleton size-7 shrink-0 rounded-md"></span><span class="skeleton h-3.5 w-32 rounded"></span>
								<span class="skeleton ml-auto h-3.5 w-16 rounded"></span>
							</div>
						{/each}
					</div>
				{/if}
			{:else if !items.length}
				<div class="surface">
					<EmptyState title={q ? 'No matching coins' : 'No coins here yet'} icon={q ? SearchIcon : RocketIcon} />
				</div>
			{:else if view === 'grid'}
				<ul class="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
					{#each items as launch (launch.id)}
						<li class={['min-w-0', fresh.has(launch.id) && '[&>a]:arrive']} animate:flip={{ duration: ms(250) }} in:fade={{ duration: fresh.has(launch.id) ? ms(200) : 0 }}>
							<CoinCard {launch} {now} flash={moves.get(launch.id)} />
						</li>
					{/each}
				</ul>
			{:else}
				<CoinTable {items} {now} {fresh} {moves} />
			{/if}
			{#if !listLoading && cursor}
				<div class="surface mt-3 overflow-hidden"><More class="border-t-0" loading={loadingMore} error={moreError} onclick={more} /></div>
			{/if}
		</div>
	</div>
</div>
