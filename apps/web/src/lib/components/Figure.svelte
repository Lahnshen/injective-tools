<script lang="ts">
	// A number as text ("$1,204.50", "<$0.01", "0.032 INJ", "7.17%"), its currency sign and unit smaller and muted, so the
	// digits stand out. Anything else ("Unavailable", "2d 4h") is shown as it is. (`leading-none`: smaller type with a line
	// height of its own makes the whole line a pixel taller, and what's under it lower than beside it.)
	// Props: value, roll? (it changes while you look: the digits roll to the next value).
	import Rolling from './Rolling.svelte'

	let { value, roll = false }: { value: string; roll?: boolean } = $props()

	const parts = $derived(/^([<≈+−-]?\$?)([\d.,]*\d[KMBT]?)( ?%| \S.*)?$/.exec(value))
</script>

{#if parts}<span class="text-[0.78em] leading-none font-normal opacity-60 empty:hidden">{parts[1]}</span>{#if roll}<Rolling value={parts[2]!} />{:else}{parts[2]}{/if}<span class="text-[0.78em] leading-none font-normal opacity-60 empty:hidden">{parts[3] ?? ''}</span>{:else}{value}{/if}
