<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'
	import Section from './Section.svelte'

	// A box for a form, or for a panel beside one: Section's box, with padding inside. Never put one in another; to set
	// something apart in it, use a tile.
	// Props: title?, count?, info?, actions? (snippet), class? (on the box), bodyClass? (on what's inside; default p-3),
	// children.
	interface Props {
		title?: string
		count?: number
		info?: string
		actions?: Snippet
		class?: string
		bodyClass?: string
		children: Snippet
	}
	let { bodyClass = '', children, ...box }: Props = $props()
</script>

<Section {...box}>
	<div class={cn('p-3', bodyClass)}>
		{@render children()}
	</div>
</Section>
