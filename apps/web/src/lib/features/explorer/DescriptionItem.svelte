<script lang="ts">
	import { untrack } from 'svelte'
	import ChevronIcon from '$lib/icons/arrow-right-s-line.svelte'
	import type { Description } from './describe/types'
	import DescriptionView, { hasBody, sentenceOf } from './DescriptionView.svelte'
	import Fields from './Fields.svelte'
	import Parts from './parts/Parts.svelte'

	// One of a group's items, a line of a list: its sentence (its title when it has none, or when no describer knows its
	// type), and under it, opened, its rows and groups (the raw fields of an unknown type), set in with a line at their left.
	// Props: item, depth, open (to start with).
	let { item, depth, open: opened }: { item: Description; depth: number; open: boolean } = $props()

	let open = $state(untrack(() => opened))
	const sentence = $derived(item.generic ? [] : sentenceOf(item))
	/** The sentence is on the line already. */
	const body = $derived(item.generic ? undefined : { ...item, summary: [] })
	const opens = $derived(body ? hasBody(body) : !!item.value)
</script>

<div class="border-b last:border-b-0">
	<!-- The button is stretched over the line; the sentence's links stay clickable above it. -->
	<div class={['relative flex min-h-9 items-center gap-2.5 px-3 py-2 leading-5', opens && 'hover:bg-foreground/[0.04]']}>
		<span class="min-w-0 flex-1 [&_a]:relative [&_a]:z-10">{#if sentence.length}<Parts parts={sentence} />{:else}{item.title}{/if}</span>
		{#if opens}
			<button
				type="button"
				class="text-muted-foreground focus-visible:after:ring-ring flex size-4 shrink-0 items-center justify-center outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset"
				aria-expanded={open}
				aria-label="{item.title}, details"
				onclick={() => (open = !open)}><ChevronIcon class={['size-4 transition-transform duration-100', open && 'rotate-90']} aria-hidden="true" /></button
			>
		{/if}
	</div>
	{#if open && opens}
		<div class="mb-2 ml-3 border-l">
			{#if body}<DescriptionView description={body} {depth} />{:else}<div class="px-3 py-1"><Fields value={item.value!} /></div>{/if}
		</div>
	{/if}
</div>
