<script lang="ts">
	import { cn } from '$lib/utils'

	// Something arriving: a strip of bars, the newest on the right (one per block, as high as its transactions). A new one
	// grows in at the right while the strip glides left by a slot (CSS transitions on transform only, so several at once
	// glide on from where they are); the oldest leave on the left. A bar whose value changes, or whose scale does, eases to
	// its new height: one that comes in before its value is known (0) grows when it is. It shows as many as fit. No timers:
	// hidden tabs cost nothing, and only the bars in view (plus the one leaving) are in the page, so it runs for hours
	// without growing.
	// Props: items ({ id, value, tone? ('plain' | 'strong': drawn like the newest), title?, href? }[], oldest first),
	// label (accessible name), height? (px, default 48), slot? (px a bar takes with its gap, default 8), max? (the value of a
	// full bar; default the largest shown), bind:active? (the id hovered or focused), class?.
	interface Item {
		id: number | string
		value: number
		tone?: 'plain' | 'strong'
		title?: string
		href?: string
	}
	interface Props {
		items: Item[]
		label: string
		height?: number
		slot?: number
		max?: number
		active?: number | string
		class?: string
	}
	let { items, label, height = 48, slot = 8, max, active = $bindable(), class: className = '' }: Props = $props()

	let width = $state(0)
	/** Those in view, and one more on the left that's gliding out. */
	const shown = $derived(width ? items.slice(-(Math.ceil(width / slot) + 1)) : [])
	const gap = $derived(slot >= 6 ? 2 : 1)

	const full = $derived(max || Math.max(1, ...shown.map((i) => i.value)))
	/** A bar's part of the height, at least a 1px line. */
	const share = (value: number) => Math.min(1, Math.max(1 / height, value / full))
</script>

<div class={cn('relative w-full min-w-0 overflow-hidden', className)} style:height="{height}px" bind:clientWidth={width} role="group" aria-label={label}>
	{#each shown as item, i (item.id)}
		{@const newest = i === shown.length - 1}
		<svelte:element
			this={item.href ? 'a' : 'div'}
			href={item.href}
			title={item.title}
			class="focus-visible:ring-ring absolute bottom-0 left-0 flex h-full items-end outline-none transition-transform duration-250 ease-out focus-visible:ring-2"
			style:width="{slot}px"
			style:padding-right="{gap}px"
			style:transform="translateX({width - (shown.length - i) * slot}px)"
			onpointerenter={() => (active = item.id)}
			onpointerleave={() => (active = undefined)}
			onfocus={() => (active = item.id)}
			onblur={() => (active = undefined)}
			aria-label={item.href ? item.title : undefined}
			role={item.href ? undefined : 'presentation'}
		>
			<span
				class={['bar bg-foreground block h-full w-full origin-bottom transition-[transform,opacity] duration-200 ease-out', active === item.id ? 'opacity-70' : newest || item.tone === 'strong' ? 'opacity-100' : 'opacity-28']}
				style:transform="scaleY({share(item.value)})"
			></span>
		</svelte:element>
	{/each}
</div>

<style>
	/* A new bar grows up from the bottom. The app's reduced-motion rule stills it. */
	.bar {
		animation: grow 200ms ease-out;
	}
	@keyframes grow {
		from {
			transform: scaleY(0);
		}
	}
</style>
