<script lang="ts">
	import { short } from '$lib/format'
	import { marketInfo, type MarketInfo } from '../describe/lookups'

	// An exchange market in a sentence: its ticker ("INJ/USDT"), the market id in its title. A shimmer while it is looked
	// up; the shortened id when the indexer doesn't know the market. Props: id.
	let { id }: { id: string } = $props()

	let found = $state.raw<{ id: string; market?: MarketInfo }>()
	$effect(() => {
		const current = id
		let live = true
		marketInfo(current).then(
			(market) => live && (found = { id: current, market }),
			() => live && (found = { id: current }),
		)
		return () => (live = false)
	})

	const loading = $derived(found?.id !== id)
	const ticker = $derived(loading ? undefined : found?.market?.ticker)
</script>

{#if loading}
	<span class="skeleton inline-block h-3.5 w-16 rounded align-middle" aria-hidden="true"></span>
{:else if ticker}
	<span class="whitespace-nowrap" title={id}>{ticker}</span>
{:else}
	<span class="font-mono text-[0.92em]" title={id}>{short(id)}</span>
{/if}
