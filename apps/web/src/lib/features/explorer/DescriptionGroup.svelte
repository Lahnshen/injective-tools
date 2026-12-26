<script lang="ts">
	import type { ClassValue } from 'svelte/elements'
	import More from '$lib/components/More.svelte'
	import CodeBlock from './CodeBlock.svelte'
	import type { Group } from './describe/types'
	import DescriptionItem from './DescriptionItem.svelte'
	import DescriptionTable from './DescriptionTable.svelte'

	// What a message holds more of: a table, or items under a band with their name ("Messages 3"), one a line. A few open
	// with their details; of many the first show, closed, and the rest on request (an exec can carry hundreds of messages).
	// Past MAX_DEPTH levels the items show as JSON: an exec inside an exec inside a proposal is rare, and indenting further
	// leaves no width on a phone.
	// Props: group, depth (1 for a message's own groups), class?.
	let { group, depth, class: className }: { group: Group; depth: number; class?: ClassValue } = $props()

	const FIRST = 8
	const FEW = 3
	const MAX_DEPTH = 3

	let all = $state(false)
	const items = $derived(group.items ?? [])
	const shown = $derived(all ? items : items.slice(0, FIRST))
</script>

<div class={className}>
	{#if group.table}
		<DescriptionTable table={group.table} />
	{:else}
		<p class="bg-band text-muted-foreground flex h-8 items-center gap-1.5 border-b px-3 text-xs tabular-nums">{group.label}{#if items.length > 1}<span>{items.length.toLocaleString('en-US')}</span>{/if}</p>
		{#if depth > MAX_DEPTH}
			<div class="p-3"><CodeBlock text={JSON.stringify(items, null, 2)} class="max-h-72" /></div>
		{:else}
			{#each shown as item, i (i)}<DescriptionItem {item} {depth} open={items.length <= FEW} />{/each}
			{#if items.length > FIRST}<More label={all ? 'Show less' : `Show all ${items.length.toLocaleString('en-US')}`} aria-expanded={all} onclick={() => (all = !all)} />{/if}
		{/if}
	{/if}
</div>
