<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fmtShare, fmtUsd } from '$lib/format'
	import type { Token } from '$lib/tokens/types'
	import { cn } from '$lib/utils'
	import TokenIcon from '../TokenIcon.svelte'

	// A ranking: rows of 28px (taller when it's in a flex column with more room, so that they fill it), largest first, each
	// label set over a bar as wide as its share of the largest (a 6% tint of the colour, square, as the row's own background),
	// its value on the right and, with `total`, its share muted beside it.
	// Rows keep their place by id when values change: they move (flip) and their bars glide.
	// Props: items ({ id, label, value, sub? (muted after the label, where the box is wide enough), href? (the row is a link), token? (its icon) }[]),
	// label (accessible name), format? (values, default fmtUsd), total? (what shares are of), color? (default
	// var(--chart-1)), class?.
	interface Item {
		id: string
		label: string
		value: number
		sub?: string
		href?: string
		token?: Token
	}
	interface Props {
		items: Item[]
		label: string
		format?: (v: number) => string
		total?: number
		color?: string
		class?: string
	}
	let { items, label, format = fmtUsd, total, color = 'var(--chart-1)', class: className = '' }: Props = $props()

	const ranked = $derived([...items].sort((a, b) => b.value - a.value))
	const largest = $derived(Math.max(0, ...items.map((i) => i.value)))
	const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
</script>

<ul class={cn('steady @container flex flex-1 flex-col py-1', className)} aria-label={label}>
	{#each ranked as item (item.id)}
		<li class="flex min-h-7 flex-1" animate:flip={{ duration: reduced ? 0 : 250 }}>
			<svelte:element
				this={item.href ? 'a' : 'div'}
				href={item.href}
				class={['relative flex w-full min-w-0 items-center gap-3 px-3', item.href && 'focus-visible:ring-ring hover:bg-foreground/[0.04] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset']}
			>
				<span
					class="absolute inset-y-0.5 left-0 transition-[width] duration-250 ease-out"
					style:width="{largest > 0 ? (Math.max(0, item.value) / largest) * 100 : 0}%"
					style:background="color-mix(in oklab, {color} 6%, transparent)"
					aria-hidden="true"
				></span>
				<span class="relative flex min-w-0 flex-1 items-center gap-2">
					{#if item.token}<TokenIcon token={item.token} size="sm" />{/if}
					<span class="truncate font-medium">{item.label}</span>
					{#if item.sub}<span class="text-muted-foreground shrink-0 @max-[19rem]:hidden">{item.sub}</span>{/if}
				</span>
				<span class="relative shrink-0 tabular-nums">
					{format(item.value)}{#if total}<span class="text-muted-foreground ml-1.5 inline-block w-12 text-right">{fmtShare(item.value / total)}</span>{/if}
				</span>
			</svelte:element>
		</li>
	{/each}
</ul>
