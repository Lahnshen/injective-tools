<script lang="ts">
	import Donut from '$lib/components/charts/Donut.svelte'
	import { seriesColor } from '$lib/components/charts/colors'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fmtAmount, fmtPct, toHuman } from '$lib/format'
	import { bands, shareOf, sum, tiers, type Ranked } from '../holders'

	// How a token is spread: what the top holder, the next 9, 40 and 150, and everyone else hold, as a ring with its legend;
	// under it, how many hold at least 1 %, at least 0.1 %, and only dust. Shares are of `whole` (the supply when known).
	// Props: holders (biggest first), whole, dust (base units under which a holding is dust), dustNote (what dust means
	// here), decimals, loading?, class?.
	interface Props {
		holders: Ranked[]
		whole: bigint
		dust: bigint
		dustNote: string
		decimals: number
		loading?: boolean
		class?: string
	}
	let { holders, whole, dust, dustNote, decimals, loading = false, class: className = '' }: Props = $props()

	/** The ring's middle is small: 2.81M rather than 2,809,038.12. */
	const compact = Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
	let active = $state<string>()
	const held = $derived(sum(holders))
	const parts = $derived(
		bands(holders).map((b, i) => ({ id: b.id, label: b.label, value: Number(toHuman(b.amount, decimals)), share: shareOf(b.amount, held), color: seriesColor(i) })),
	)
	const counts = $derived(tiers(holders, whole, dust))
	const lines = $derived([
		{ label: 'At least 1%', count: counts.percent },
		{ label: 'At least 0.1%', count: counts.tenth },
		{ label: 'Dust', count: counts.dust, info: dustNote },
	])
</script>

<Section title="How it’s spread" class={className}>
	<div class="@container p-3">
		{#if loading}
			<div class="flex flex-col items-center gap-4 @[19rem]:flex-row" aria-busy="true" aria-label="Loading">
				<span class="skeleton size-[132px] shrink-0 rounded-full"></span>
				<div class="flex w-full flex-col gap-2">
					{#each { length: 5 }, i (i)}<span class="skeleton h-5 rounded-sm"></span>{/each}
				</div>
			</div>
		{:else}
			<div class="flex flex-col items-center gap-x-5 gap-y-3 @[19rem]:flex-row">
				<Donut {parts} label="How it’s spread" size={132} width={12} format={(v) => (v >= 10_000 ? compact.format(v) : fmtAmount(v))} bind:active />
				<ul class="w-full min-w-0 flex-1" aria-label="Holders by rank">
					{#each parts as p (p.id)}
						<li
							class={['flex h-7 items-center gap-2 transition-opacity duration-100', active !== undefined && active !== p.id && 'opacity-45']}
							onpointerenter={() => (active = p.id)}
							onpointerleave={() => (active = undefined)}
						>
							<span class="size-2 shrink-0 rounded-[1px]" style:background={p.color} aria-hidden="true"></span>
							<span class="min-w-0 flex-1 truncate">{p.label}</span>
							<span class="text-muted-foreground shrink-0 text-xs tabular-nums">{fmtPct(p.share, 1)}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	<table class="w-full border-t text-[13px]">
		<thead class="sr-only">
			<tr><th>Holders</th><th>How many</th></tr>
		</thead>
		<tbody>
			{#each lines as line (line.label)}
				<tr class="h-9 border-b last:border-0">
					<td class="px-3">
						<span class="inline-flex items-center gap-1.5">{line.label}{#if line.info}<InfoTip text={line.info} label="What counts as dust" />{/if}</span>
					</td>
					<td class="px-3 text-right tabular-nums">
						{#if loading}<span class="skeleton ml-auto block h-4 w-12 rounded-sm"></span>{:else}{line.count.toLocaleString('en-US')}{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</Section>
