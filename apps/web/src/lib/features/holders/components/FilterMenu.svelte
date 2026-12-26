<script lang="ts" module>
	/** The filters as typed: the floor in tokens, and the pasted list of addresses as text. */
	export type FilterInput = { min: string; contracts: boolean; modules: boolean; without: string }
</script>

<script lang="ts">
	import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/svelte/popover'
	import Check from '$lib/components/Check.svelte'
	import { typedAmount } from '$lib/amount-field'
	import FilterIcon from '$lib/icons/filter-3-line.svelte'

	// The holder list's filters, in a popover behind a button in the list's title bar: at least so many tokens, contracts
	// left out, module accounts and burn addresses left out, addresses from a pasted list left out.
	// Props: bind:value (FilterInput), symbol, decimals, active (how many filters are on: shown on the button), without
	// (how many addresses the pasted list holds).
	interface Props {
		value: FilterInput
		symbol: string
		decimals: number
		active: number
		without: number
	}
	let { value = $bindable(), symbol, decimals, active, without }: Props = $props()
</script>

<Popover>
	<PopoverTrigger
		aria-label="Filters"
		class="text-muted-foreground hover:text-foreground data-open:text-foreground focus-visible:ring-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-transparent px-2 text-xs font-normal outline-none transition-colors focus-visible:ring-2"
	>
		<FilterIcon class="size-3.5" aria-hidden="true" />
		<span class="max-sm:hidden">Filter</span>{#if active}<span class="text-foreground tabular-nums">{active}</span>{/if}
	</PopoverTrigger>
	<PopoverContent
		side="bottom"
		align="end"
		sideOffset={6}
		class="overlay flex w-72 max-w-[calc(100vw-2rem)] origin-(--transform-origin) flex-col gap-3 p-3 transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
	>
		<PopoverTitle class="text-[13px] leading-5 font-medium">Filters</PopoverTitle>
		<label class="flex flex-col gap-1">
			<span class="text-muted-foreground text-xs">At least</span>
			<span class="field">
				<input
					class="min-w-0 flex-1 bg-transparent tabular-nums outline-none"
					inputmode="decimal"
					autocomplete="off"
					placeholder="0"
					value={value.min}
					oninput={(e) => (value.min = typedAmount(e, decimals, value.min))}
				/>
				<span class="text-muted-foreground max-w-24 truncate">{symbol}</span>
			</span>
		</label>
		<div class="flex flex-col gap-2">
			<Check bind:checked={value.contracts}>Leave out contracts</Check>
			<Check bind:checked={value.modules}>Leave out module accounts and burn addresses</Check>
		</div>
		<label class="flex flex-col gap-1">
			<span class="text-muted-foreground flex justify-between text-xs">
				Leave out these addresses{#if without}<span class="tabular-nums">{without.toLocaleString('en-US')}</span>{/if}
			</span>
			<textarea
				class="field h-20 resize-none py-1.5 font-mono text-xs leading-4"
				spellcheck="false"
				placeholder="inj1… or 0x…, one per line"
				bind:value={value.without}
			></textarea>
		</label>
	</PopoverContent>
</Popover>
