<script lang="ts">
	import { cn } from '$lib/utils'

	// Placeholder rows while something loads: shimmering bars, one under the other.
	// Props: rows (default 3), height (px per bar; default 16), class? (on the wrapper; e.g. gap or width).
	interface Props {
		rows?: number
		height?: number
		class?: string
	}
	let { rows = 3, height = 16, class: className = '' }: Props = $props()
</script>

<div class={cn('flex flex-col gap-2', className)} aria-busy="true" aria-label="Loading">
	{#each { length: rows }, i (i)}
		<span class="skeleton block w-full rounded-md" style:height="{height}px" style:width={i === rows - 1 && rows > 1 ? '66%' : undefined}></span>
	{/each}
</div>
