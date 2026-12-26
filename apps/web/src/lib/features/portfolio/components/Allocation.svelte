<script lang="ts">
	import Donut from '$lib/components/charts/Donut.svelte'
	import { seriesColor } from '$lib/components/charts/colors'
	import { share } from '$lib/components/charts/scale'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import PieIcon from '$lib/icons/pie-chart-line.svelte'
	import { fmtShare, fmtUsd } from '$lib/format'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { cn } from '$lib/utils'
	import { allocation } from '../allocation'
	import type { Piece } from '../history'

	// What net worth is made of, by token or by place (Wallet, Staking…): a donut and its list beside it, or under it when
	// the box is narrow. Hovering a part in either lights it up in both. Debts aren't in the donut: they're named under it.
	// One part only: the list alone.
	// Props: pieces (piecesOf()), loading (the wallet isn't in yet), class?.
	let { pieces, loading, class: className = '' }: { pieces: Piece[]; loading: boolean; class?: string } = $props()

	let by = $state<'tokens' | 'places'>('tokens')
	let active = $state<string | undefined>()

	const result = $derived(allocation(pieces, by, (denom) => tokenOf(denom).symbol))
	const parts = $derived(result.parts.map((p, i) => ({ ...p, color: seriesColor(i) })))
	const shares = $derived(share(parts.map((p) => p.value)))
</script>

<Section title="Allocation" class={cn('flex flex-col', className)}>
	{#snippet actions()}
		<SegmentedTabs
			bind:value={by}
			options={[
				{ value: 'tokens', label: 'Tokens' },
				{ value: 'places', label: 'Places' },
			]}
			label="Allocation by"
			size="sm"
		/>
	{/snippet}

	<div class="@container flex flex-1 flex-col justify-center p-3">
		{#if loading}
			<div class="flex flex-col items-center gap-4 @[19rem]:flex-row" aria-busy="true" aria-label="Loading">
				<span class="skeleton size-[148px] shrink-0 rounded-full"></span>
				<div class="flex w-full flex-col gap-2">
					{#each { length: 5 }, i (i)}<span class="skeleton h-5 rounded-sm"></span>{/each}
				</div>
			</div>
		{:else if !parts.length}
			<EmptyState icon={PieIcon} title="Nothing priced yet" />
		{:else}
			<div class="flex flex-col items-center gap-x-5 gap-y-3 @[19rem]:flex-row">
				{#if parts.length > 1}
					<Donut {parts} label="Allocation" bind:active />
				{/if}
				<ul class="-mb-2 w-full min-w-0 flex-1 @[19rem]:mb-0" aria-label="Allocation">
					{#each parts as p, i (p.id)}
						<li
							class={['flex h-7 items-center gap-2 transition-opacity duration-100', active !== undefined && active !== p.id && 'opacity-45']}
							onpointerenter={() => (active = p.id)}
							onpointerleave={() => (active = undefined)}
						>
							<span class="size-2 shrink-0 rounded-[1px]" style:background={p.color} aria-hidden="true"></span>
							<span class="min-w-0 flex-1 truncate" title={p.label}>{p.label}</span>
							<span class="text-muted-foreground shrink-0 text-xs tabular-nums" title={fmtUsd(p.value)}>{fmtShare(shares[i]!)}</span>
						</li>
					{/each}
				</ul>
			</div>
			{#if result.debts > 0}
				<p class="text-muted-foreground mt-3 text-xs">Borrowed <span class="text-foreground tabular-nums">{fmtUsd(result.debts)}</span></p>
			{/if}
		{/if}
	</div>
</Section>
