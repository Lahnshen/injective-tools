<script lang="ts">
	// The explorer's home: search in the bar; the figures; blocks as they come; the latest blocks and transactions coming
	// in; then the network, the economy and trading over a range kept in the URL (?range=), what the chain is busy with,
	// and the validators. Each box reads its own source: one that fails says so in its box, the rest carry on.
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { apiGet } from '$lib/api'
	import type { StakeOverview, Validator } from '$lib/features/stake/types'
	import { blockTime } from '$lib/features/explorer/home/block-list'
	import Blocks from '$lib/features/explorer/home/Blocks.svelte'
	import BlockTime from '$lib/features/explorer/home/BlockTime.svelte'
	import { nameProposers, useBlocks } from '$lib/features/explorer/home/feed.svelte'
	import Busy from '$lib/features/explorer/home/Busy.svelte'
	import Economy from '$lib/features/explorer/home/Economy.svelte'
	import Figures from '$lib/features/explorer/home/Figures.svelte'
	import LatestBlocks from '$lib/features/explorer/home/LatestBlocks.svelte'
	import LiveTxs, { TABS, type Tab } from '$lib/features/explorer/home/LiveTxs.svelte'
	import Network from '$lib/features/explorer/home/Network.svelte'
	import { RANGES, rangeOf, type Range } from '$lib/features/explorer/home/ranges'
	import Search from '$lib/features/explorer/home/Search.svelte'
	import Trading from '$lib/features/explorer/home/Trading.svelte'
	import type { Economy as EconomyAnswer, Live, Network as NetworkAnswer, Trading as TradingAnswer } from '$lib/features/explorer/home/types'
	import Validators from '$lib/features/explorer/home/Validators.svelte'
	import { resource } from '$lib/resource.svelte'
	import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'
	import { untrack } from 'svelte'

	/** The API reads the chain's latest transactions at most this often, for every viewer at once. */
	const LIVE_EVERY = 2_500

	let tab = $state<Tab>('all')

	/** The latest transactions of a tab: Trading asks for perps and spot, and puts them together newest first. */
	async function loadLive(which: Tab, signal: AbortSignal): Promise<Live> {
		const kinds = TABS.find((t) => t.value === which)?.kinds
		if (!kinds) return apiGet<Live>('/stats/live', { signal })
		const answers = await Promise.all(kinds.map((kind) => apiGet<Live>(`/stats/live?kind=${kind}`, { signal })))
		return { ...answers[0], txs: answers.flatMap((a) => a.txs).sort((a, b) => b.n - a.n).slice(0, 40) }
	}
	const live = resource(() => `stats/live/${tab}`, (signal) => loadLive(tab, signal), { every: LIVE_EVERY })
	const network = resource(() => 'stats/network', (signal) => apiGet<NetworkAnswer>('/stats/network', { signal }), { every: 60_000 })
	const economy = resource(() => 'stats/economy', (signal) => apiGet<EconomyAnswer>('/stats/economy', { signal }), { every: 600_000 })
	const trading = resource(() => 'stats/trading', (signal) => apiGet<TradingAnswer>('/stats/trading', { signal }), { every: 300_000 })
	const validators = resource(() => 'stake/validators', (signal) => apiGet<Validator[]>('/stake/validators', { signal }), { every: 600_000 })
	// For the staking APR, while the economy's answer has none of its own.
	const overview = resource(() => (economy.value && economy.value.inj.apr === undefined ? 'stake/overview' : undefined), (signal) => apiGet<StakeOverview>('/stake/overview', { signal }))

	// The figures and the mix go by every answer, whichever tab asked: another tab's list doesn't blank them.
	let latest = $state.raw<Live>()
	$effect(() => {
		if (live.value) latest = live.value
	})

	const feed = useBlocks()
	const pace = $derived(blockTime(feed.blocks))
	$effect(() => {
		const list = validators.value
		if (list) untrack(() => nameProposers(list))
	})

	$effect(() => {
		if (!tokens.loaded) void loadTokens() // symbols, decimals and logos
	})

	// Read from the URL once; a choice is written back without navigating (90 days, the usual, leaves it out).
	let range = $state<Range>(rangeOf(page.url.searchParams.get('range')))
	function setRange(value: string) {
		range = rangeOf(value)
		const params = new URLSearchParams(page.url.search)
		if (range === '90d') params.delete('range')
		else params.set('range', range)
		const search = params.size ? `?${params}` : ''
		if (search !== page.url.search) void goto(`${page.url.pathname}${search}`, { replace: true, shallow: true })
	}
</script>

<svelte:head><title>Explorer · Injective Tools</title></svelte:head>

<PageHeader title="Explorer">
	{#snippet actions()}<Search />{/snippet}
</PageHeader>
<div class="mx-auto flex w-full max-w-7xl flex-col gap-3">
	<Figures
		live={latest}
		network={network.value}
		economy={economy.value}
		failed={{ live: !latest && !!live.error, network: !network.value && !!network.error, economy: !economy.value && !!economy.error }}
		every={LIVE_EVERY}
	/>
	<Blocks />
	<!-- Every row stands on the same thirds, so the boxes' sides line up down the page. -->
	<div class="grid items-start gap-3 lg:grid-cols-[5fr_7fr] xl:grid-cols-3 xl:[&>:last-child]:col-span-2">
		<LatestBlocks />
		<LiveTxs answer={live.value} bind:tab error={live.error} onretry={live.refresh} every={LIVE_EVERY} />
	</div>

	<div class="flex h-7 items-center justify-between">
		<h2 class="font-medium">Network</h2>
		<SegmentedTabs value={range} options={RANGES} label="Range of the charts" size="sm" onchange={setRange} />
	</div>
	<Network network={network.value} error={network.error} onretry={network.refresh} {range} />
	<Economy economy={economy.value} error={economy.error} onretry={economy.refresh} {range} apr={overview.value?.apr} />
	<Trading trading={trading.value} error={trading.error} onretry={trading.refresh} {range} />
	<div class="grid gap-3 lg:grid-cols-3 lg:[&>:first-child]:col-span-2">
		<Validators validators={validators.value} error={validators.error} onretry={validators.refresh} />
		<div class="flex min-w-0 flex-col gap-3">
			<Busy live={latest} error={live.error} onretry={live.refresh} />
			<BlockTime network={network.value} error={network.error} onretry={network.refresh} {range} now={pace} />
		</div>
	</div>
</div>
