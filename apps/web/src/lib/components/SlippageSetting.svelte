<script lang="ts">
	import Settings2Icon from '$lib/icons/equalizer-2-line.svelte'
	import TriangleAlertIcon from '$lib/icons/alert-line.svelte'
	import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@ui-sdk/svelte/popover'
	import { cn } from '$lib/utils'

	// Max slippage: a small gear button showing the current value, opening a popover with presets and a custom value.
	// Warns above 3%; accepts up to 50%.
	// Props: bind:bps (basis points: 50 = 0.5%), disabled? (shows the value but can't be changed or opened, e.g. while a
	// transaction carrying it is being signed), class?.
	interface Props {
		bps: number
		disabled?: boolean
		class?: string
	}
	let { bps = $bindable(50), disabled = false, class: className = '' }: Props = $props()

	const PRESETS = [10, 50, 100]
	const MAX_BPS = 5000
	const pct = (value: number) => `${value / 100}%`

	let open = $state(false)
	let custom = $state('')
	// Disabled while it is open (a transaction just started): close it, so nothing in it can change.
	$effect(() => {
		if (disabled) open = false
	})

	function setCustom(event: Event & { currentTarget: HTMLInputElement }) {
		const text = event.currentTarget.value.replace(',', '.')
		if (!/^\d{0,2}(\.\d{0,2})?$/.test(text)) return void (event.currentTarget.value = custom)
		custom = text
		const next = Math.round(Number(text) * 100)
		if (text && next > 0 && next <= MAX_BPS) bps = next
	}

	const choice = 'h-6 rounded-sm px-2 text-xs tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring'
</script>

<!-- Each time it opens, the field shows the current value when it isn't a preset. -->
<Popover bind:open onOpenChange={(next) => next && (custom = PRESETS.includes(bps) ? '' : String(bps / 100))}>
	<PopoverTrigger
		aria-label="Max slippage: {pct(bps)}"
		{disabled}
		class={cn(
			'text-muted-foreground hover:text-foreground data-open:text-foreground focus-visible:ring-ring inline-flex h-6 items-center gap-1 rounded-sm border-0 bg-transparent px-1.5 text-xs font-normal outline-none hover:bg-transparent focus-visible:ring-2 data-disabled:pointer-events-none data-disabled:opacity-60',
			bps > 300 && 'text-warning hover:text-warning',
			className,
		)}
	>
		<Settings2Icon class="size-3.5" aria-hidden="true" />
		<span class="tabular-nums">{pct(bps)}</span>
	</PopoverTrigger>
	<PopoverContent
		side="bottom"
		align="end"
		sideOffset={6}
		class="overlay w-60 max-w-[calc(100vw-2rem)] origin-(--transform-origin) gap-0 p-3 transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0"
	>
		<PopoverTitle class="text-[13px] leading-5 font-medium">Max slippage</PopoverTitle>
		<PopoverDescription class="text-muted-foreground text-xs leading-4">The trade fails rather than fill at a worse price.</PopoverDescription>
		<div class="mt-2.5 flex items-center gap-1">
			{#each PRESETS as preset (preset)}
				<button
					type="button"
					class={[choice, bps === preset ? 'bg-foreground/10 text-foreground' : 'bg-muted/80 text-muted-foreground hover:text-foreground']}
					aria-pressed={bps === preset}
					{disabled}
					onclick={() => {
						bps = preset
						custom = ''
					}}
				>
					{pct(preset)}
				</button>
			{/each}
			<label class="field ml-auto h-6 w-20 gap-1 px-2 text-xs">
				<input
					class="text-right tabular-nums"
					inputmode="decimal"
					autocomplete="off"
					placeholder="Custom"
					aria-label="Custom max slippage, in percent"
					value={custom}
					{disabled}
					oninput={setCustom}
				/><span class="text-muted-foreground">%</span>
			</label>
		</div>
		{#if bps > 300}
			<p class="text-warning mt-2.5 flex items-start gap-1.5 text-xs leading-4">
				<TriangleAlertIcon class="mt-px size-3.5 shrink-0" aria-hidden="true" />
				High: it may fill at a much worse price.
			</p>
		{/if}
	</PopoverContent>
</Popover>
