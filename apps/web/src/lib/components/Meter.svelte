<script lang="ts" module>
	/** One part of a bar: how much of it (a fraction of the whole), and its colour (a background class). */
	export interface MeterPart {
		share: number
		class?: string
		title?: string
	}
</script>

<script lang="ts">
	import { cn } from '$lib/utils'

	// A thin bar showing a share of something, or how something divides: progress to a goal, votes for and against, what a
	// portfolio is made of. Parts too small to see still get a sliver.
	// Props: value (a fraction, or MeterPart[]), label (its accessible name), tone? (one value's background class; default
	// bg-foreground/80), mark? (a fraction where a line stands: a threshold), size? ('sm' 3px | 'md' 4px | 'lg' 8px;
	// default 'md'), class?.
	interface Props {
		value: number | MeterPart[]
		label: string
		tone?: string
		mark?: number
		size?: 'sm' | 'md' | 'lg'
		class?: string
	}
	let { value, label, tone = 'bg-foreground/80', mark, size = 'md', class: className = '' }: Props = $props()

	const parts = $derived((typeof value === 'number' ? [{ share: value, class: tone }] : value).filter((p): p is MeterPart => p.share > 0))
	const total = $derived(parts.reduce((sum, p) => sum + Math.min(1, p.share), 0))
	const percent = $derived(Math.round(Math.min(1, total) * 100))
	const bar = $derived({ sm: 'h-[3px] rounded-[1px]', md: 'h-1 rounded-[1px]', lg: 'h-2 rounded-[1px]' }[size])
</script>

<div class={cn('relative w-full', bar, className)} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
	<div class="bg-foreground/[0.08] flex h-full gap-0.5 overflow-hidden rounded-[inherit]">
		{#each parts as part, i (i)}
			<span class={['h-full min-w-1 rounded-[1px] transition-[width] duration-300 ease-out', part.class ?? tone]} style:width="{Math.min(1, part.share) * 100}%" title={part.title}></span>
		{/each}
	</div>
	{#if mark !== undefined}<span class="bg-foreground/60 absolute -inset-y-0.5 w-px" style:left="{Math.min(1, mark) * 100}%" aria-hidden="true"></span>{/if}
</div>
