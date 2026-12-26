<script lang="ts">
	import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/svelte/segmented-control'
	import { cn } from '$lib/utils'

	// A row of options with one chosen. Arrow keys move between them. Three looks:
	//   'text': words with a line under the chosen one, for what a page or a table shows (Positions, Open orders…). It's as
	//     tall as a Section's title bar, so its line sits on the bar's. Too many for a phone's width scroll sideways.
	//   'sm': a compact switcher (28px tall), for a choice inside a form or a page's header.
	//   'md': the same, filling its container (32px tall): Buy/Sell in a form.
	// An option's `count` shows muted after its label (on a phone only the chosen option's, so a long row still fits).
	// Props: bind:value, options ({ value, label, count? }[]), label (accessible name), size? (default 'md'), disabled?,
	// class? (on the row), onchange?(value).
	interface Props {
		value: string
		options: { value: string; label: string; count?: number | string }[]
		label: string
		size?: 'text' | 'sm' | 'md'
		disabled?: boolean
		class?: string
		onchange?: (value: string) => void
	}
	let { value = $bindable(), options, label, size = 'md', disabled = false, class: className = '', onchange }: Props = $props()

	const text = $derived(size === 'text')
	const counted = $derived(options.some((o) => o.count !== undefined))
</script>

<SegmentedControl
	aria-label={label}
	{value}
	{disabled}
	onValueChange={(next) => {
		if (next === null) return
		value = next
		onchange?.(next)
	}}
	class={cn(
		'relative isolate border-0',
		text
			? 'fade-x -mb-px flex h-9 max-w-full items-stretch gap-4.5 overflow-x-auto rounded-none bg-transparent p-0 [scrollbar-width:none]'
			: ['bg-foreground/[0.045] grid-flow-col gap-0 rounded-md p-0.5', counted ? 'auto-cols-max' : 'auto-cols-fr', size === 'md' ? 'grid w-full' : 'inline-grid'],
		className,
	)}
>
	<SegmentedControlIndicator
		class={cn(
			'absolute border-0 transition-[left,width] duration-180 ease-out data-[activation-direction=none]:transition-none [&:not([data-visible])]:hidden',
			text ? 'bg-foreground top-auto bottom-0 h-[1.5px] rounded-none' : 'raised -z-10 rounded-sm',
		)}
	/>
	{#each options as option (option.value)}
		<SegmentedControlItem
			value={option.value}
			class={cn(
				'text-muted-foreground hover:text-foreground data-checked:text-foreground focus-visible:ring-ring z-10 rounded-sm border-0 bg-transparent font-medium whitespace-nowrap outline-none transition-colors duration-100 focus-visible:ring-2',
				text ? 'h-full flex-none px-0 text-[13px] focus-visible:ring-inset' : size === 'md' ? 'h-7 px-3 text-[13px]' : 'h-6 px-2.5 text-xs',
			)}
		>
			{option.label}{#if option.count !== undefined}<span class="text-muted-foreground ml-1.5 hidden font-normal tabular-nums in-data-checked:inline sm:inline">{option.count.toLocaleString('en-US')}</span>{/if}
		</SegmentedControlItem>
	{/each}
</SegmentedControl>
