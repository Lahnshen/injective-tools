<script lang="ts">
	import type { Component } from 'svelte'
	import type { SVGAttributes } from 'svelte/elements'
	import { cn } from '$lib/utils'

	// An icon on a small square: what a transaction is, what a list would hold, a tool.
	// Props: icon (a component of $lib/icons), size? ('sm' 24px | 'md' 28px | 'lg' 36px; default 'md'), class?.
	interface Props {
		icon: Component<SVGAttributes<SVGSVGElement>>
		size?: 'sm' | 'md' | 'lg'
		class?: string
	}
	let { icon: Icon, size = 'md', class: className = '' }: Props = $props()

	const box = $derived({ sm: 'size-6 rounded-sm [&>svg]:size-3.5', md: 'size-7 rounded-md [&>svg]:size-4', lg: 'size-9 rounded-md [&>svg]:size-4.5' }[size])
</script>

<span class={cn('bg-foreground/[0.05] text-muted-foreground inline-flex shrink-0 items-center justify-center', box, className)} aria-hidden="true">
	<Icon />
</span>
