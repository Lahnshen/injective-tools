<script lang="ts">
	import ArrowDownIcon from '$lib/icons/arrow-down-line.svelte'
	import ArrowUpIcon from '$lib/icons/arrow-up-line.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import { fmtPct } from '$lib/format'
	import type { Book } from '$lib/features/trade/book'
	import { type BigNumber, tickDecimals } from '$lib/features/trade/math'
	import { bidShare, groupLevels, nearPrice, spreadOf, type Row } from '../depth'
	import { blink, flash } from '../flash'
	import type { PerpMarket } from '../markets'
	import { fixed, size } from '../text'

	// The orderbook: asks above (the best at the bottom), bids below, as many of each as fit, grouped by `step`. A row's
	// background, from the right, is its running total's share of the deepest side shown; a level whose size changed lights
	// up. Orders nowhere near the price are left out (depth.ts). Between the sides, the mark price with the way it moved, and the spread. At the bottom, how the depth shown divides
	// between buyers and sellers. A thin book shows its few rows against the spread; a side with none says so. Clicking a
	// level puts its price in the order form.
	// Props: market, book? (undefined while it loads), error (its last failure), mark?, step (the grouping, a price),
	// unit ('base' | 'usd': sizes and totals), onpick(price), onretry().
	interface Props {
		market: PerpMarket
		book: Book | undefined
		error: string
		mark: BigNumber | undefined
		step: BigNumber
		unit: 'base' | 'usd'
		onpick: (price: BigNumber) => void
		onretry: () => void
	}
	let { market, book, error, mark, step, unit, onpick, onretry }: Props = $props()

	const ROW = 20
	let height = $state(0)
	// Header 24, the spread at least 26, the share bar 24: the rest is shared by the two sides. The spread's line takes the
	// few pixels no row fits in.
	const fit = $derived(Math.max(2, Math.floor((height - 74) / ROW)))
	const above = $derived(Math.floor(fit / 2))

	const shown = $derived(book?.marketId === market.id ? book : undefined)
	const asks = $derived(shown ? groupLevels(nearPrice(shown.asks, mark?.toNumber()), step, 'ask', above) : [])
	const bids = $derived(shown ? groupLevels(nearPrice(shown.bids, mark?.toNumber()), step, 'bid', fit - above) : [])
	const deepest = $derived(Math.max(asks.at(-1)?.total ?? 0, bids.at(-1)?.total ?? 0))
	const spread = $derived(spreadOf(shown?.bids[0]?.price, shown?.asks[0]?.price))
	const share = $derived(bidShare(bids, asks))
	const decimals = $derived(tickDecimals(step))
	const sizeDecimals = $derived(tickDecimals(market.quantityTick))

	// The mark's direction: the way it last moved.
	let up = $state(true)
	let before: number | undefined
	$effect(() => {
		const now = mark?.toNumber()
		if (now !== undefined && before !== undefined && now !== before) up = now > before
		before = now
	})

	const value = (r: Row, n: number) => (unit === 'usd' ? n * r.price.toNumber() : n)
	const amount = (n: number) => (unit === 'usd' ? size(n, 0) : size(n, sizeDecimals))
</script>

{#snippet side(rows: Row[], kind: 'bid' | 'ask')}
	<div class={['flex shrink-0 flex-col overflow-hidden', kind === 'ask' ? 'justify-end' : 'justify-start']} style:height="{(kind === 'ask' ? above : fit - above) * ROW}px">
		{#if !shown}
			{#each { length: Math.min(above, 6) } as _, i (i)}<div class="flex h-5 items-center px-3"><span class="skeleton h-2.5 w-full rounded-sm"></span></div>{/each}
		{:else if !rows.length}
			<p class="text-muted-foreground flex h-5 items-center justify-center text-[11px]">No orders</p>
		{:else}
			{#each kind === 'ask' ? [...rows].reverse() : rows as r (r.price.toFixed())}
				<button
					type="button"
					class="hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.07] relative grid h-5 w-full shrink-0 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11.5px] tabular-nums outline-none"
					aria-label="Limit at {fixed(r.price.toNumber(), decimals)}"
					onclick={() => onpick(r.price)}
					{@attach blink(r.size)}
				>
					<span
						class={['absolute inset-y-0 right-0 w-full origin-right transition-transform duration-150 ease-out', kind === 'ask' ? 'bg-short/12' : 'bg-long/12']}
						style:transform="scaleX({deepest ? r.total / deepest : 0})"
						aria-hidden="true"
					></span>
					<span class={['relative text-left', kind === 'ask' ? 'text-short' : 'text-long']}>{fixed(r.price.toNumber(), decimals)}</span>
					<span class="relative">{amount(value(r, r.size))}</span>
					<span class="text-muted-foreground relative">{amount(value(r, r.total))}</span>
				</button>
			{/each}
		{/if}
	</div>
{/snippet}

<div class="flex h-full min-h-0 flex-col" bind:clientHeight={height}>
	{#if error && !shown}
		<LoadError what="the orderbook" {error} {onretry} class="flex-1 justify-center" />
	{:else}
		<div class="text-muted-foreground grid h-6 shrink-0 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11px]">
			<span class="text-left">Price</span>
			<span>Size</span>
			<span>Total</span>
		</div>
		{@render side(asks, 'ask')}
		<div class="bg-band flex min-h-[26px] flex-1 items-center justify-between gap-2 border-y px-3 text-xs tabular-nums">
			<span class={['flex items-center gap-1 text-[13px]', up ? 'text-long' : 'text-short']} title="Mark price" {@attach flash(mark?.toNumber())}>
				{mark ? fixed(mark.toNumber(), decimals) : '–'}
				{#if mark}{#if up}<ArrowUpIcon class="size-3" aria-hidden="true" />{:else}<ArrowDownIcon class="size-3" aria-hidden="true" />{/if}{/if}
			</span>
			{#if spread}<span class="text-muted-foreground text-[11px]">Spread <span class="text-foreground">{fixed(spread.abs.toNumber(), tickDecimals(market.priceTick))}</span> ({fmtPct(spread.pct, 3)})</span>{/if}
		</div>
		{@render side(bids, 'bid')}
		<div class="flex h-6 shrink-0 items-center gap-2 border-t px-3 text-[11px] tabular-nums">
			{#if share !== undefined}
				<span class="text-long shrink-0">B {Math.round(share * 100)}%</span>
				<span class="bg-short/30 relative h-1 flex-1 overflow-hidden rounded-[1px]" aria-hidden="true">
					<span class="bg-long/70 absolute inset-y-0 left-0 w-full origin-left transition-transform duration-150 ease-out" style:transform="scaleX({share})"></span>
				</span>
				<span class="text-short shrink-0">{100 - Math.round(share * 100)}% S</span>
			{/if}
		</div>
	{/if}
</div>
