<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'

	// A word or two about something, on a tint in the colour of what it says: a side (Long), a state (Failed), a caution
	// (Unverified). Not for what's usual: an active validator needs no label.
	// Props: tone ('neutral' | 'success' | 'warning' | 'destructive' | 'long' | 'short'; default 'neutral'), title?, class?, children.
	interface Props {
		tone?: 'neutral' | 'success' | 'warning' | 'destructive' | 'long' | 'short'
		title?: string
		class?: string
		children: Snippet
	}
	let { tone = 'neutral', title, class: className = '', children }: Props = $props()

	const tones = {
		neutral: 'bg-foreground/[0.06] text-muted-foreground',
		success: 'bg-success/12 text-success',
		warning: 'bg-warning/12 text-warning',
		destructive: 'bg-destructive/12 text-destructive',
		long: 'bg-long/12 text-long',
		short: 'bg-short/12 text-short',
	}
</script>

<span
	class={cn('inline-flex h-[17px] shrink-0 items-center gap-1 rounded-sm px-1.5 text-[11px] leading-none font-medium whitespace-nowrap [&_svg]:size-3', tones[tone], className)}
	{title}
>
	{@render children()}
</span>
