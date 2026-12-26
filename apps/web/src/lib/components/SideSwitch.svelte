<script lang="ts">
	import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/svelte/segmented-control'
	import { cn } from '$lib/utils'

	// Which side of a trade, filling its row: Buy or Sell, or Long or Short (`labels`), the chosen one in its colour.
	// Props: bind:value ('buy' | 'sell'), labels? (default ['Buy', 'Sell']), disabled?, onchange?(value), class?.
	type Side = 'buy' | 'sell'
	interface Props {
		value: Side
		labels?: [buy: string, sell: string]
		disabled?: boolean
		onchange?: (value: Side) => void
		class?: string
	}
	let { value = $bindable(), labels = ['Buy', 'Sell'], disabled = false, onchange, class: className = '' }: Props = $props()

	const sides = $derived([
		{ value: 'buy', label: labels[0], on: 'data-checked:text-long data-checked:hover:text-long' },
		{ value: 'sell', label: labels[1], on: 'data-checked:text-short data-checked:hover:text-short' },
	])
</script>

<SegmentedControl
	aria-label="{labels[0]} or {labels[1].toLowerCase()}"
	{value}
	{disabled}
	onValueChange={(next) => {
		if (next !== 'buy' && next !== 'sell') return
		value = next
		onchange?.(next)
	}}
	class={cn('bg-foreground/[0.05] relative isolate grid h-8 w-full auto-cols-fr grid-flow-col gap-0 rounded-md border-0 p-0.5', className)}
>
	<SegmentedControlIndicator
		class={[
			'absolute -z-10 rounded-sm border-0 transition-[left,width,background-color] duration-180 ease-out data-[activation-direction=none]:transition-none [&:not([data-visible])]:hidden',
			value === 'buy' ? 'bg-long/15' : 'bg-short/15',
		]}
	/>
	{#each sides as side (side.value)}
		<SegmentedControlItem
			value={side.value}
			class={cn(
				'text-muted-foreground hover:text-foreground focus-visible:ring-ring z-10 h-7 rounded-sm border-0 bg-transparent px-3 text-[13px] font-medium whitespace-nowrap outline-none transition-colors duration-100 focus-visible:ring-2',
				side.on,
			)}
		>
			{side.label}
		</SegmentedControlItem>
	{/each}
</SegmentedControl>
