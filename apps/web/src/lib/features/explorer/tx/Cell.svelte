<script lang="ts">
	import type { Snippet } from 'svelte'

	// One figure of a transaction's or a block's summary: its label, the value (17px, its unit smaller where the caller sets
	// it so) and a muted line under it. Like Stat, with room for links and a Meter in the value or the line.
	// Props: label, children (the value), beside? (snippet on the value's line, under it where there's no room), sub? (snippet:
	// the line under it, for a row where every cell has one), loading? (a shimmer instead of the value).
	let { label, children, beside, sub, loading = false }: { label: string; children: Snippet; beside?: Snippet; sub?: Snippet; loading?: boolean } = $props()
</script>

<div class="bg-card min-w-0 px-3 py-2.5">
	<div class="text-muted-foreground truncate text-xs leading-4">{label}</div>
	{#if loading}
		<span class="mt-1 flex h-5 items-center"><span class="skeleton h-4 w-20"></span></span>
	{:else}
		<div class={['mt-1 text-[17px] leading-5 tracking-[-0.01em] tabular-nums', beside ? 'flex flex-wrap items-baseline gap-x-2' : 'truncate']}>
			{#if beside}
				<span class="min-w-0 truncate">{@render children()}</span>
				<span class="text-muted-foreground text-xs tracking-normal">{@render beside()}</span>
			{:else}
				{@render children()}
			{/if}
		</div>
	{/if}
	{#if sub}<div class="text-muted-foreground mt-1 flex min-w-0 items-center gap-2 truncate text-xs leading-4 tabular-nums">{@render sub()}</div>{/if}
</div>
