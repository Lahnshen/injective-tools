<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'
	import Figure from './Figure.svelte'
	import InfoTip from './InfoTip.svelte'

	// One of the two or three figures a page is about: its label, the figure big, a line under it, and at the foot of the cell
	// what belongs to it. The cells stand side by side in one box, whose own colour shows through the gaps as hairlines:
	// `<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip lg:grid-cols-3">`.
	// Props: label, info? (an InfoTip after the label), value? (text: a currency sign and a unit show smaller; not given:
	// skeletons), sub? (text or snippet), title? (the exact value, on hover), tone? ('default' | 'long' | 'short' |
	// 'warning'), roll? (its digits roll when it changes), body? (snippet: instead of the value and its line, e.g. a
	// LoadError with -mx-3), children? (the foot: a button or a bar with mb-0.5, smaller figures), class?.
	interface Props {
		label: string
		info?: string
		value?: string
		sub?: string | Snippet
		title?: string
		tone?: 'default' | 'long' | 'short' | 'warning'
		roll?: boolean
		body?: Snippet
		children?: Snippet
		class?: string
	}
	let { label, info, value, sub, title, tone = 'default', roll = false, body, children, class: className = '' }: Props = $props()

	const TONES = { default: '', long: 'text-long', short: 'text-short', warning: 'text-warning' }
</script>

<div class={cn('bg-card flex min-w-0 flex-col px-3 py-2.5', className)}>
	<p class="text-muted-foreground flex items-center gap-1 text-xs leading-4">{label}{#if info}<InfoTip text={info} label="About {label}" />{/if}</p>
	{#if body}
		{@render body()}
	{:else if value === undefined}
		<span class="mt-0.5 flex h-8 items-center"><span class="skeleton h-6 w-36 max-w-full"></span></span>
		<span class="flex h-5 items-center"><span class="skeleton h-3 w-20"></span></span>
	{:else}
		<p class={['mt-0.5 truncate text-[26px] leading-8 tracking-[-0.02em] tabular-nums', TONES[tone]]} title={title ?? value}><Figure {value} {roll} /></p>
		{#if sub}
			<div class="text-muted-foreground leading-5 tabular-nums">{#if typeof sub === 'string'}{sub}{:else}{@render sub()}{/if}</div>
		{/if}
	{/if}
	{#if children}<div class="mt-auto pt-3">{@render children()}</div>{/if}
</div>
