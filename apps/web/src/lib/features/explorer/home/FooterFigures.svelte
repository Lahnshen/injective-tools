<script lang="ts">
	// The figures under a chart, side by side after its hairline: a muted label over each value.
	// Props: items ({ label, value (text; '' while unknown: a skeleton), title? }[]).
	let { items }: { items: { label: string; value: string; title?: string }[] } = $props()
</script>

<dl class="grid divide-x" style:grid-template-columns="repeat({items.length}, minmax(0, 1fr))">
	{#each items as item (item.label)}
		<div class="min-w-0 px-3 py-2">
			<dt class="text-muted-foreground truncate text-xs leading-4">{item.label}</dt>
			<dd class="h-5 truncate leading-5 tabular-nums" title={item.title}>
				{#if item.value}{item.value}{:else}<span class="skeleton inline-block h-3 w-14 align-middle"></span>{/if}
			</dd>
		</div>
	{/each}
</dl>
