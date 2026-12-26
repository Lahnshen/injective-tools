<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'
	import Figure from './Figure.svelte'
	import InfoTip from './InfoTip.svelte'

	// One figure: its label, the value, an optional line under it. It always stands in a Stats row, a cell of it.
	// Props: label, info? (an InfoTip after the label), value (text: a currency sign and a unit show smaller), beside? (text or
	// snippet on the value's line, e.g. a <Change class="text-xs tracking-normal">; under it where there's no room), sub?
	// (text or snippet, a line under it: for a row where every cell has one; what only one cell says goes beside its value),
	// title? (the exact value, on hover), tone? ('default' | 'long' | 'short' | 'warning'),
	// live? (it changes while you look: its digits roll), loading? (shimmer instead of the value), href? (the whole cell is
	// a link), class?.
	interface Props {
		label: string
		info?: string
		value: string
		beside?: string | Snippet
		sub?: string | Snippet
		title?: string
		tone?: 'default' | 'long' | 'short' | 'warning'
		live?: boolean
		loading?: boolean
		href?: string
		class?: string
	}
	let { label, info, value, beside, sub, title, tone = 'default', live = false, loading = false, href, class: className = '' }: Props = $props()
</script>

<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	class={cn('bg-card block min-w-0 px-3 py-2.5', href && 'hover:bg-tile focus-visible:ring-ring transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-inset', className)}
>
	<div class="text-muted-foreground flex min-w-0 items-center gap-1 text-xs leading-4">
		<span class="truncate">{label}</span>
		{#if info}<InfoTip text={info} label="About {label}" />{/if}
	</div>
	{#if loading}
		<!-- Same height as the value, so nothing moves when it arrives. -->
		<span class="mt-1 flex h-5 items-center"><span class="skeleton h-4 w-20"></span></span>
	{:else}
		{#key live || value}
			<div
				class={[
					'mt-1 min-h-5 text-[17px] leading-5 tracking-[-0.01em] tabular-nums',
					beside ? 'flex flex-wrap items-baseline gap-x-2' : 'truncate',
					!live && 'settle',
					tone === 'long' && 'text-long',
					tone === 'short' && 'text-short',
					tone === 'warning' && 'text-warning',
				]}
				title={title ?? value}
			>
				{#if beside}
					<span class="min-w-0 truncate"><Figure {value} roll={live} /></span>
					{#if typeof beside === 'string'}<span class="text-muted-foreground text-xs tracking-normal">{beside}</span>{:else}{@render beside()}{/if}
				{:else}
					<Figure {value} roll={live} />
				{/if}
			</div>
		{/key}
	{/if}
	{#if sub}
		<div class="text-muted-foreground mt-1 truncate text-xs leading-4 tabular-nums">
			{#if typeof sub === 'string'}{sub}{:else}{@render sub()}{/if}
		</div>
	{/if}
</svelte:element>
