<script lang="ts">
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { cn } from '$lib/utils'
	import { LINK, blockPath, height } from '../links'

	// A list row's age cell: how long ago (the date in its title), the block under it in muted text; "Pending" before
	// it is in a block. Props: time? (ms), block?, now (ms).
	let { time, block, now }: { time?: number; block?: number | null; now: number } = $props()
</script>

{#if time === undefined || block === null || block === undefined}
	<span class="text-muted-foreground">Pending</span>
{:else}
	<span class="block whitespace-nowrap" title={fmtExactTime(time)}>{fmtAge(time, now)}</span>
	<a href={blockPath(block)} class={cn(LINK, 'text-muted-foreground hover:text-foreground relative z-10 block w-fit text-xs tabular-nums')}>{height(block)}</a>
{/if}
