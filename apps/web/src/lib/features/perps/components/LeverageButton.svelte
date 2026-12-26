<script lang="ts" module>
	import { DEFAULT_LEVERAGE } from '$lib/features/rfq/config'

	const key = (marketId: string) => `hub-perps-leverage:${marketId}`

	/** The leverage last used on this market in this browser, else the default, within 1…max. */
	export function storedLeverage(marketId: string, max: number): number {
		let saved: number | undefined
		try {
			saved = Number(localStorage.getItem(key(marketId))) || undefined
		} catch {
			// Storage blocked: the default.
		}
		return Math.max(1, Math.min(max, Math.round(saved ?? DEFAULT_LEVERAGE)))
	}

	export function storeLeverage(marketId: string, value: number) {
		try {
			localStorage.setItem(key(marketId), String(value))
		} catch {
			// Storage blocked: it's remembered for this visit only.
		}
	}
</script>

<script lang="ts">
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/svelte/popover'
	import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/svelte/slider'

	// The leverage cell at the top of the order form ("10x" and a chevron), opening a popover: a slider from 1x to the
	// market's maximum with marks at 1x, a quarter, half and the max, and a field to type it. The page remembers it per
	// market (storedLeverage / storeLeverage).
	// Props: bind:value (whole number), max, disabled?, onchange?(value), class?.
	interface Props {
		value: number
		max: number
		disabled?: boolean
		onchange?: (value: number) => void
		class?: string
	}
	let { value = $bindable(), max, disabled = false, onchange, class: className = '' }: Props = $props()

	const marks = $derived([...new Set([1, Math.round(max / 4), Math.round(max / 2), max])].filter((m) => m >= 1))
	const at = (m: number) => (max > 1 ? ((m - 1) / (max - 1)) * 100 : 0)

	function set(next: number) {
		const clean = Math.max(1, Math.min(max, Math.round(next)))
		if (!Number.isFinite(clean) || clean === value) return
		value = clean
		onchange?.(clean)
	}
</script>

<Popover>
	<PopoverTrigger
		{disabled}
		aria-label="Leverage {value}x: change"
		class={[
			'hover:bg-foreground/[0.08] data-open:bg-foreground/[0.08] focus-visible:ring-ring inline-flex h-7 items-center justify-center gap-0.5 rounded-sm border-0 bg-foreground/[0.05] px-2 text-xs font-medium tabular-nums outline-none transition-colors duration-100 focus-visible:ring-2 data-disabled:opacity-50',
			className,
		]}
	>
		{value}x<ChevronDownIcon class="text-muted-foreground size-3.5" aria-hidden="true" />
	</PopoverTrigger>
	<PopoverContent
		side="bottom"
		align="end"
		sideOffset={6}
		initialFocus="[data-autofocus]"
		class="overlay w-64 max-w-[calc(100vw-2rem)] origin-(--transform-origin) gap-0 p-3 transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
	>
		<div class="flex items-center justify-between gap-3">
			<PopoverTitle class="font-medium">Leverage</PopoverTitle>
			<label class="field h-7 w-20 gap-0.5 px-2 text-xs">
				<input
					data-autofocus
					class="text-right tabular-nums"
					inputmode="numeric"
					autocomplete="off"
					aria-label="Leverage"
					value={String(value)}
					onchange={(e) => {
						set(Number(e.currentTarget.value.replace(/\D/g, '')) || 1)
						e.currentTarget.value = String(value)
					}}
				/><span class="text-muted-foreground">x</span>
			</label>
		</div>
		<Slider {value} min={1} {max} step={1} onValueChange={(next) => set(Array.isArray(next) ? next[0]! : next)} class="mx-[7px] mt-3 min-w-0 gap-0">
			<SliderControl class="h-5">
				<SliderTrack class="bg-foreground/15 h-1 rounded-[1px]">
					<SliderIndicator class="bg-foreground/70" />
					<SliderThumb aria-label="Leverage" class="bg-background border-foreground/70 size-3.5" />
				</SliderTrack>
			</SliderControl>
		</Slider>
		<div class="relative mx-[7px] mt-1 h-4 text-[11px] tabular-nums">
			{#each marks as m (m)}
				<button
					type="button"
					class={['absolute -translate-x-1/2 transition-colors hover:text-foreground', m === value ? 'text-foreground' : 'text-muted-foreground']}
					style:left="{at(m)}%"
					onclick={() => set(m)}
				>
					{m}x
				</button>
			{/each}
		</div>
		<p class="text-muted-foreground mt-2 text-xs leading-4">Higher leverage puts the liquidation price closer.</p>
	</PopoverContent>
</Popover>
