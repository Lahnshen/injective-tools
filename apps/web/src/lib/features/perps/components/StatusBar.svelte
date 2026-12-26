<script lang="ts">
	import Change from '$lib/components/Change.svelte'
	import { fmtPrice } from '$lib/format'
	import MarketIcon from '$lib/features/trade/components/MarketIcon.svelte'
	import { perpUrl } from '$lib/features/trade/links'
	import type { Summary } from '$lib/features/trade/markets'
	import { flash } from '../flash'
	import { byVolume, type PerpMarket } from '../markets'

	// The line along the bottom of the terminal, 28px: whether the page is live ("Reconnecting…" while RFQ's price stream or
	// the last reads failed), then the ten busiest markets by 24h volume with their price (it flashes as the 30 s summaries
	// move it) and 24h change; one opens its market. It scrolls sideways when it doesn't fit.
	// Props: markets, summaries, live (false while something failed).
	let { markets, summaries, live }: { markets: PerpMarket[]; summaries: Record<string, Summary>; live: boolean } = $props()

	// Without the summaries there's nothing to say about them.
	const top = $derived(Object.keys(summaries).length ? byVolume(markets, summaries).slice(0, 10) : [])
</script>

<div class="flex h-7 min-w-0 items-center gap-4 px-3 text-[11px]">
	<span class={['flex shrink-0 items-center gap-1.5', live ? 'text-muted-foreground' : 'text-warning']} role="status">
		{#if live}<span class="live"></span>Live{:else}<span class="bg-warning size-1.5 rounded-full"></span>Reconnecting…{/if}
	</span>
	<span class="bg-border h-3.5 w-px shrink-0" aria-hidden="true"></span>
	<nav class="fade-x relative flex min-w-0 flex-1 items-center gap-4 overflow-x-auto [scrollbar-width:none]" aria-label="Busiest markets">
		{#each top as m (m.id)}
			{@const s = summaries[m.id]}
			<a href={perpUrl(m.id)} class="hover:bg-foreground/[0.05] -mx-1 flex shrink-0 items-center gap-1.5 rounded-sm px-1 py-0.5 tabular-nums transition-colors duration-100">
				<MarketIcon market={m} size="sm" />
				<span class="font-medium">{m.baseSymbol}</span>
				<span {@attach flash(s?.price)}>{fmtPrice(s?.price)}</span>
				<Change value={s?.change} class="text-[11px]" />
			</a>
		{/each}
	</nav>
</div>
