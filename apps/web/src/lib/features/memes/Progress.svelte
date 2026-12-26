<script lang="ts">
	import Meter from '$lib/components/Meter.svelte'
	import { progressLabel } from './text'
	import type { MemeLaunch } from './types'

	// A coin's bonding-curve progress in a table cell: a thin 64px bar with the percentage, or the word for a coin that
	// isn't on its curve ("Graduated", "Founding sale").
	// Props: launch.
	let { launch }: { launch: Pick<MemeLaunch, 'progressPct' | 'phase'> } = $props()

	const pct = $derived(Math.min(100, Math.max(0, launch.progressPct)))
	const onCurve = $derived(launch.phase === 'curve')
</script>

{#if onCurve}
	<span class="inline-flex items-center justify-end gap-2">
		<Meter value={pct / 100} label="Curve progress" size="sm" class="w-16" />
		<span class="w-12 text-right tabular-nums">{progressLabel(launch)}</span>
	</span>
{:else}
	<span class="text-muted-foreground">{progressLabel(launch)}</span>
{/if}
