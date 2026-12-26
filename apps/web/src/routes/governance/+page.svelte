<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import { onMount, untrack } from 'svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fetchGovParams } from '$lib/features/governance/api'
	import GovStats from '$lib/features/governance/list/GovStats.svelte'
	import OpenCards from '$lib/features/governance/list/OpenCards.svelte'
	import ProposalList from '$lib/features/governance/list/ProposalList.svelte'
	import { govList, loadOpenHeadlines, loadProposals, openHeadlines } from '$lib/features/governance/list/state.svelte'
	import type { GovParams } from '$lib/features/governance/types'
	import { filterOf, type Filter } from '$lib/features/governance/list/view'
	import { isActive } from '$lib/features/governance/status'

	// /governance: the figures, the open proposals as cards when there are six or fewer, then every proposal, open ones
	// first, with a status filter and a search, both kept in the URL (?status=…&q=…). Open proposals get their plain-words
	// headline once the list is up.
	const CARDS_UP_TO = 6
	const REFRESH_MS = 60_000
	const RETRY_MS = 15_000

	let filter = $state<Filter>(filterOf(page.url.searchParams.get('status')))
	let query = $state(page.url.searchParams.get('q') ?? '')

	// Ticks the time left ("Ends in 2d 4h") between refreshes.
	let now = $state(Date.now())
	let params = $state.raw<GovParams>()
	onMount(() => {
		void loadProposals()
		// The rules and bonded INJ: the figures and cards show without them.
		void fetchGovParams().then(
			(p) => (params = p),
			() => {},
		)
		const timer = setInterval(() => (now = Date.now()), 30_000)
		return () => clearInterval(timer)
	})

	const open = $derived(govList.proposals?.filter((p) => isActive(p.status)).sort((a, b) => b.id - a.id) ?? [])
	const anyOpen = $derived(open.length > 0)
	const carded = $derived(anyOpen && open.length <= CARDS_UP_TO)

	$effect(() => {
		if (open.length) void untrack(() => loadOpenHeadlines(open))
	})

	// Tallies and statuses change only while something is open; a tab that was hidden catches up when it shows again.
	$effect(() => {
		if (!anyOpen) return
		const refresh = () => document.visibilityState === 'visible' && void loadProposals()
		const timer = setInterval(refresh, REFRESH_MS)
		document.addEventListener('visibilitychange', refresh)
		return () => {
			clearInterval(timer)
			document.removeEventListener('visibilitychange', refresh)
		}
	})

	// Until the list first loads (the API answers 503 for about a minute while it reads the chain), try again by itself.
	$effect(() => {
		if (govList.proposals || !govList.error || govList.loading) return
		const timer = setTimeout(() => void loadProposals(true), RETRY_MS)
		return () => clearTimeout(timer)
	})

	$effect(() => {
		const params = new URLSearchParams()
		if (filter !== 'all') params.set('status', filter)
		if (query.trim()) params.set('q', query.trim())
		const search = params.size ? `?${params}` : ''
		untrack(() => {
			if (search !== page.url.search) void goto(`${page.url.pathname}${search}`, { replace: true, shallow: true })
		})
	})
</script>

<svelte:head><title>Governance · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title="Governance">
		{#snippet actions()}
			<Button href="/governance/new" variant="outline" size="sm">New proposal</Button>
		{/snippet}
	</PageHeader>

	<div class="mb-3 flex flex-col gap-3">
		<GovStats proposals={govList.proposals} {params} />
		{#if carded}<OpenCards proposals={open} {params} {now} headlines={openHeadlines} />{/if}
	</div>

	<ProposalList
		proposals={govList.proposals}
		{carded}
		{now}
		error={govList.error}
		retrying={govList.loading}
		onretry={() => void loadProposals(true)}
		bind:filter
		bind:query
	/>
</div>
