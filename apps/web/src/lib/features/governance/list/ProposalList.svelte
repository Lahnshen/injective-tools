<script lang="ts">
	import GovernmentIcon from '$lib/icons/government-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { isActive } from '../status'
	import type { ProposalSummary } from '../types'
	import ProposalRow from './ProposalRow.svelte'
	import { openHeadlines } from './state.svelte'
	import { FILTERS, inFilter, matches, ordered, type Filter } from './view'

	// Every proposal, open ones first, then newest first: status tabs with counts, a search (title or id) at the right,
	// 25 rows and "Show more". On All without a search, the open ones and the ended ones each under a heading with their count.
	// Open ones the page shows as cards above aren't listed there again (`carded`).
	// Props: proposals (undefined while loading: skeleton rows), carded (the open ones are cards), now (ms), error (why it couldn't load, '' when fine),
	// retrying (a retry is under way), onretry(), bind:filter, bind:query.
	interface Props {
		proposals: ProposalSummary[] | undefined
		carded: boolean
		now: number
		error: string
		retrying: boolean
		onretry: () => void
		filter: Filter
		query: string
	}
	let { proposals, carded, now, error, retrying, onretry, filter = $bindable(), query = $bindable() }: Props = $props()

	const PAGE = 25
	let shown = $state(PAGE)

	// Counts follow the search, so each tab says what it would show.
	const found = $derived(proposals && ordered(proposals.filter((p) => matches(p, query))))
	const counts = $derived(found && (Object.fromEntries(FILTERS.map((f) => [f.value, found.filter((p) => inFilter(p, f.value)).length])) as Record<Filter, number>))
	const everything = $derived(filter === 'all' && !query.trim())
	const rows = $derived(found?.filter((p) => inFilter(p, filter) && !(everything && carded && isActive(p.status))) ?? [])
	const grouped = $derived(everything && !carded)
	// Open ones come first (ordered), so they're the rows before the first ended one.
	const openCount = $derived(rows.filter((p) => isActive(p.status)).length)

	function choose(next: Filter) {
		filter = next
		shown = PAGE
	}
</script>

<Section stack>
	{#snippet header()}
		<SegmentedTabs
			size="text"
			label="Proposal status"
			value={filter}
			options={FILTERS.map((f) => ({ ...f, count: counts?.[f.value] }))}
			onchange={(v) => choose(v as Filter)}
		/>
	{/snippet}
	{#snippet actions()}
		<SearchField
			size="sm"
			class="w-full sm:w-56"
			placeholder="Search title or #id"
			label="Search proposals"
			bind:value={query}
			oninput={() => (shown = PAGE)}
		/>
	{/snippet}

	{#if !proposals && error}
		<LoadError what="the proposals" {error} busy={retrying} {onretry} />
	{:else if !proposals}
		{#each { length: 10 }, i (i)}
			<div class="flex items-center gap-3 border-b px-3 py-2 last:border-b-0" aria-hidden="true">
				<span class="skeleton size-7 shrink-0 rounded-md"></span>
				<div class="min-w-0 flex-1">
					<div class="flex h-4 items-center"><span class="skeleton block h-3 w-3/5 rounded"></span></div>
					<div class="flex h-4 items-center"><span class="skeleton block h-2.5 w-40 rounded"></span></div>
				</div>
				<span class="skeleton hidden h-3 w-20 rounded sm:block"></span>
			</div>
		{/each}
	{:else if !rows.length}
		<EmptyState title="No proposals found" icon={GovernmentIcon} />
	{:else}
		<div>
			{#each rows.slice(0, shown) as p, i (p.id)}
				{@const open = isActive(p.status)}
				{#if grouped && (i === 0 || isActive(rows[i - 1]!.status) !== open)}
					<div class="bg-band flex h-8 items-center gap-1.5 border-b px-3 text-xs">
						<span class="font-medium">{open ? 'Open' : 'Ended'}</span>
						<span class="text-muted-foreground tabular-nums">{(open ? openCount : rows.length - openCount).toLocaleString('en-US')}</span>
					</div>
				{/if}
				<ProposalRow proposal={p} {now} headline={open ? openHeadlines[p.id] : undefined} />
			{/each}
		</div>
		{#if rows.length > shown}<More onclick={() => (shown += PAGE)} />{/if}
	{/if}
</Section>
