<script lang="ts">
	import { fmtPct, fmtUsd } from '$lib/format'
	import { num } from '$lib/features/rfq/decimal'
	import type { Pricing } from '$lib/features/rfq/pricing.svelte'
	import { tickDecimals } from '$lib/features/trade/math'
	import { flash } from '../flash'
	import type { PerpMarket } from '../markets'
	import { fixed } from '../text'

	// TrueCurrent's makers' live prices for the market, by order size: what to sell at above (the largest size on top), the
	// mark in the middle, what to buy at below. Columns Price, Up to (the size the price holds for), Away (from the mark).
	// As many sizes as fit, the smallest first; the mark's line takes the few pixels no row fits in. A row's background, from
	// the right, is its size's share of the largest shown.
	// Only the mark flashes as it moves: every price here changes every second.
	// Props: market, pricing? (undefined until the stream has it), failed? (the stream's down).
	let { market, pricing, failed = false }: { market: PerpMarket; pricing: Pricing | undefined; failed?: boolean } = $props()

	const mark = $derived(pricing ? num(pricing.mark) : undefined)
	const tiers = $derived(pricing?.tiers ?? [])
	const decimals = $derived(tickDecimals(market.priceTick))

	let height = $state(0)
	// Header 24 and the mark at least 26: the rest is shared by the two sides, the sizes nearest the mark first.
	const rows = $derived(Math.max(2, Math.floor((height - 50) / 20)))
	const above = $derived(Math.floor(rows / 2))
	/** There are more sizes than fit: they fill the panel. */
	const full = $derived(tiers.length >= rows - above)
	const largest = $derived(tiers.slice(0, rows - above).at(-1)?.notionalUsd ?? 0)

	type Line = { price: number; upTo: number }
	const asks = $derived<Line[]>(tiers.slice(0, above).map((t) => ({ price: num(t.ask), upTo: t.notionalUsd })).reverse())
	const bids = $derived<Line[]>(tiers.slice(0, rows - above).map((t) => ({ price: num(t.bid), upTo: t.notionalUsd })))
	/** "$825", "$50K". */
	const usd = (n: number) => (n >= 1000 ? fmtUsd(n, { compact: true }) : `$${Math.round(n)}`)
	const away = (price: number) => (mark ? (price - mark) / mark : undefined)
</script>

{#snippet side(lines: Line[], kind: 'bid' | 'ask')}
	<div class={['flex min-h-0 flex-col overflow-hidden', full ? 'shrink-0' : 'flex-1', kind === 'ask' ? 'justify-end' : 'justify-start']}>
		{#if !pricing}
			{#each { length: 4 } as _, i (i)}<div class="flex h-5 items-center px-3"><span class="skeleton h-2.5 w-full rounded-sm"></span></div>{/each}
		{:else}
			{#each lines as l (l.upTo)}
				{@const a = away(l.price)}
				<div class="relative grid h-5 shrink-0 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11.5px] tabular-nums">
					<span
						class={['absolute inset-y-0 right-0 w-full origin-right transition-transform duration-150 ease-out', kind === 'ask' ? 'bg-short/12' : 'bg-long/12']}
						style:transform="scaleX({largest ? l.upTo / largest : 0})"
						aria-hidden="true"
					></span>
					<span class={['relative text-left', kind === 'ask' ? 'text-short' : 'text-long']}>{fixed(l.price, decimals)}</span>
					<span class="relative">{usd(l.upTo)}</span>
					<span class="text-muted-foreground relative">{a === undefined ? '–' : `${a > 0 ? '+' : a < 0 ? '−' : ''}${fmtPct(Math.abs(a), 3)}`}</span>
				</div>
			{/each}
		{/if}
	</div>
{/snippet}

<div class="flex h-full min-h-0 flex-col" bind:clientHeight={height}>
	<div class="text-muted-foreground grid h-6 shrink-0 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11px]">
		<span class="text-left">Price</span>
		<span>Up to</span>
		<span>Away</span>
	</div>
	{#if pricing && !tiers.length}
		<p class="text-muted-foreground flex flex-1 items-center justify-center text-xs">No quotes right now</p>
	{:else if failed && !pricing}
		<p class="text-muted-foreground flex flex-1 items-center justify-center text-xs">The makers' prices are reconnecting…</p>
	{:else}
		{@render side(asks, 'ask')}
		<div class={['bg-band flex min-h-[26px] items-center justify-between gap-2 border-y px-3 text-xs tabular-nums', full ? 'flex-1' : 'shrink-0']}>
			<span class="text-[13px]" title="TrueCurrent's mark price" {@attach flash(mark)}>{mark !== undefined ? fixed(mark, decimals) : '–'}</span>
			<span class="text-muted-foreground text-[11px]">Mark</span>
		</div>
		{@render side(bids, 'bid')}
	{/if}
</div>
