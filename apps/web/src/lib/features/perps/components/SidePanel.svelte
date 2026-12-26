<script lang="ts" module>
	export type SideTab = 'chart' | 'makers' | 'book' | 'trades'
</script>

<script lang="ts">
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
	import { untrack, type Snippet } from 'svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import type { Pricing } from '$lib/features/rfq/pricing.svelte'
	import type { Book } from '$lib/features/trade/book'
	import { type BigNumber, plain } from '$lib/features/trade/math'
	import { defaultStep, STEPS } from '../depth'
	import type { PerpMarket } from '../markets'
	import Makers from './Makers.svelte'
	import OrderBook from './OrderBook.svelte'
	import TradesList from './TradesList.svelte'

	// The panel beside the chart, its tabs in its title bar: Makers (TrueCurrent's quotes, only on markets it quotes, and
	// then first: orders go there), Book, Trades; where the terminal is narrower, Chart comes first and the chart is here too.
	// With the book: its grouping (multiples of the tick) and the unit of its sizes in the title bar. With the makers: what
	// an RFQ quote is.
	// Props: market, bind:tab, withChart? (a Chart tab: `chart` is its content), book?, bookError, mark?, pricing?,
	// pricingFailed?, onpick(price) (a book level clicked), onbookretry(), ontradesstatus?(ok).
	interface Props {
		market: PerpMarket
		tab: SideTab
		chart?: Snippet
		book: Book | undefined
		bookError: string
		mark: BigNumber | undefined
		pricing: Pricing | undefined
		pricingFailed?: boolean
		onpick: (price: BigNumber) => void
		onbookretry: () => void
		ontradesstatus?: (ok: boolean) => void
	}
	let { market, tab = $bindable(), chart, book, bookError, mark, pricing, pricingFailed = false, onpick, onbookretry, ontradesstatus }: Props = $props()

	const options = $derived(
		[
			chart && { value: 'chart', label: 'Chart' },
			market.rfq && { value: 'makers', label: 'Makers' },
			{ value: 'book', label: 'Book' },
			{ value: 'trades', label: 'Trades' },
		].filter((o) => !!o),
	)
	// A tab the new market doesn't have (Makers) falls back to the first.
	$effect(() => {
		if (!options.some((o) => o.value === tab)) tab = options[0]!.value as SideTab
	})

	// --- The book's grouping and unit ---
	let multiple = $state(1)
	let unit = $state<'base' | 'usd'>('base')
	// A new market starts at its sensible grouping, once its price is known.
	let groupedFor = ''
	$effect(() => {
		const id = market.id
		const price = mark?.toNumber()
		untrack(() => {
			if (groupedFor === id || !price) return
			groupedFor = id
			multiple = defaultStep(market.priceTick, price)
		})
	})
	const step = $derived(market.priceTick.times(multiple))
</script>

<section class="flex h-full min-h-0 flex-col" aria-label="Book and trades">
	<div class="flex h-9 shrink-0 items-stretch justify-between gap-2 border-b px-3">
		<SegmentedTabs value={tab} onchange={(v) => (tab = v as SideTab)} {options} label="Show" size="text" class="min-w-0" />
		{#if tab === 'book'}
			<div class="-mr-1.5 flex shrink-0 items-center">
				<Menu>
					<MenuTrigger
						class="text-muted-foreground hover:text-foreground data-open:text-foreground focus-visible:ring-ring inline-flex h-6 items-center gap-0.5 rounded-sm border-0 bg-transparent px-1.5 text-xs tabular-nums outline-none focus-visible:ring-2"
						aria-label="Group prices by {plain(step)}"
					>
						{plain(step)}<ChevronDownIcon class="size-3.5" aria-hidden="true" />
					</MenuTrigger>
					<MenuContent side="bottom" align="end" sideOffset={4} class="overlay min-w-24 p-1">
						{#each STEPS as s (s)}
							<MenuItem class={['data-highlighted:bg-muted h-7 min-h-0 justify-end rounded-sm px-2 text-xs tabular-nums', s === multiple && 'text-foreground font-medium']} onSelect={() => (multiple = s)}>
								{plain(market.priceTick.times(s))}
							</MenuItem>
						{/each}
					</MenuContent>
				</Menu>
				<button
					type="button"
					class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-6 items-center rounded-sm px-1.5 text-xs outline-none focus-visible:ring-2"
					aria-label="Sizes in {unit === 'base' ? market.baseSymbol : 'USD'}: show them in {unit === 'base' ? 'USD' : market.baseSymbol}"
					onclick={() => (unit = unit === 'base' ? 'usd' : 'base')}
				>
					{unit === 'base' ? market.baseSymbol : 'USD'}
				</button>
			</div>
		{:else if tab === 'makers'}
			<div class="flex shrink-0 items-center">
				<InfoTip text="Makers answer each order with a signed price for its size, good for a couple of seconds: market orders here fill at these prices, without touching the orderbook." label="About the makers' prices" />
			</div>
		{/if}
	</div>
	<div class="min-h-0 flex-1">
		{#if tab === 'chart'}
			{@render chart?.()}
		{:else if tab === 'makers'}
			<Makers {market} {pricing} failed={pricingFailed} />
		{:else if tab === 'book'}
			<OrderBook {market} {book} error={bookError} {mark} {step} {unit} {onpick} onretry={onbookretry} />
		{:else}
			<TradesList {market} onstatus={ontradesstatus} />
		{/if}
	</div>
</section>
