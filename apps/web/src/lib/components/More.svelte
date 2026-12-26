<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements'
	import { cn } from '$lib/utils'
	import { Spinner } from './ui/spinner'

	// The line under a list with more to show: "Show more" for the next page, "Show all 24" / "Show less" for rows that are
	// already here. When the next page fails, it says so and the button tries again.
	// Props: label? (default "Show more"), loading?, error? (why the next page failed), onclick, class?; anything else goes
	// on the button (aria-expanded).
	interface Props extends Omit<HTMLButtonAttributes, 'class' | 'onclick'> {
		label?: string
		loading?: boolean
		error?: string
		onclick: () => void
		class?: string
	}
	let { label = 'Show more', loading = false, error = '', onclick, class: className = '', ...rest }: Props = $props()
</script>

<div class={cn('bg-band flex h-8 items-center gap-3 border-t px-3 text-xs', className)}>
	{#if error && !loading}<span class="text-muted-foreground min-w-0 truncate" title={error}>Couldn’t load more.</span>{/if}
	<button
		{...rest}
		type="button"
		class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex shrink-0 items-center gap-1.5 rounded-sm outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none"
		disabled={loading}
		{onclick}
	>
		{error && !loading ? 'Retry' : label}{#if loading}<Spinner class="size-3" />{/if}
	</button>
</div>
