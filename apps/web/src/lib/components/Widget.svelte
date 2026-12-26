<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'

	// The box of a form made of tiles (AmountInput): Swap, Bridge, Stake. The tiles sit 4px inside its edge, then the button,
	// as wide as they are, then the details. Text outside a tile pads itself with px-3, so it lines up with theirs.
	// Props: header? (snippet: what the form does, a SegmentedTabs size="text" whose line then sits on the bar's own), actions?
	// (snippet, at the bar's right end), class?, children.
	interface Props {
		header?: Snippet
		actions?: Snippet
		class?: string
		children: Snippet
	}
	let { header, actions, class: className = '', children }: Props = $props()
</script>

<div class={cn('surface flex min-w-0 flex-col gap-1 p-1', className)}>
	{#if header}
		<!-- As tall as a Section's title bar and as wide as the box; its text starts where the tiles' text does. -->
		<div class="-mx-1 -mt-1 flex h-9 shrink-0 items-center justify-between gap-3 border-b px-4">
			{@render header()}
			{#if actions}<div class="flex shrink-0 items-center gap-0.5">{@render actions()}</div>{/if}
		</div>
	{/if}
	{@render children()}
</div>
