<script lang="ts">
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import Rolling from '$lib/components/Rolling.svelte'
	import StarFillIcon from '$lib/icons/star-fill.svelte'
	import StarIcon from '$lib/icons/star-line.svelte'
	import { fmtAmount, fmtPct, fmtPrice, fmtUsd } from '$lib/format'
	import type { BigNumber } from '$lib/features/trade/math'
	import { quoteUsd, volumeUsd, type PerpStats, type Summary } from '$lib/features/trade/markets'
	import { favourites, toggleFavourite } from '../favourites.svelte'
	import { flash } from '../flash'
	import type { PerpMarket } from '../markets'
	import { hms } from '../text'
	import MarketSelector from './MarketSelector.svelte'

	// The bar across the top of the terminal, 44px, one line that scrolls sideways when it doesn't fit: a star (favourite),
	// the market button (opens the selector), the mark price (its digits roll, it flashes the way it moved), then small
	// figures, label over value: 24h change, 24h volume, open interest, funding with the time to the next payment, the
	// oracle price.
	// Props: market, markets, summaries, stats (the chain's perp figures, each there once it's in), pending (the first
	// answers are still coming), mark? (the price to show), onselect(id).
	interface Props {
		market: PerpMarket
		markets: PerpMarket[]
		summaries: Record<string, Summary>
		stats: PerpStats
		pending: boolean
		mark?: BigNumber
		onselect: (id: string) => void
	}
	let { market, markets, summaries, stats, pending, mark, onselect }: Props = $props()

	let now = $state(Date.now())
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1000)
		return () => clearInterval(timer)
	})

	const summary = $derived(summaries[market.id])
	const starred = $derived(favourites.has(market.id))
	const price = $derived(mark?.toNumber())

	const change = $derived.by(() => {
		if (!summary) return undefined
		const abs = summary.price - summary.open
		const sign = abs > 0 ? '+' : abs < 0 ? '−' : ''
		return { text: `${sign}${fmtPrice(Math.abs(abs))} / ${sign}${fmtPct(Math.abs(summary.change))}`, tone: abs > 0 ? 'text-long' : abs < 0 ? 'text-short' : '' }
	})
	const volume = $derived.by(() => {
		const usd = volumeUsd(market, summaries)
		return usd !== undefined ? fmtUsd(usd, { compact: true }) : summary && `${fmtAmount(summary.volume)} ${market.quoteSymbol}`
	})
	const openInterest = $derived.by(() => {
		const oi = stats.openInterest
		const usd = quoteUsd(market)
		if (!oi) return undefined
		return mark && usd !== undefined ? fmtUsd(oi.times(mark).toNumber() * usd, { compact: true }) : `${fmtAmount(oi.toNumber())} ${market.baseSymbol}`
	})
	// Funding is paid every interval (an hour): the chain's next time, or the next boundary once that has passed.
	const interval = $derived(market.fundingInterval || 3600)
	const nextFunding = $derived.by(() => {
		const boundary = Math.ceil(now / 1000 / interval) * interval
		return stats.nextFundingAt && stats.nextFundingAt > now / 1000 ? stats.nextFundingAt : boundary
	})
	const rate = $derived(stats.fundingRate?.toNumber())
	const yearly = $derived(rate === undefined ? undefined : rate * ((365 * 86_400) / interval))
</script>

{#snippet figure(label: string, value: string | undefined, tone = '')}
	<div class="flex shrink-0 flex-col justify-center">
		<span class="text-muted-foreground text-[11px] leading-3.5">{label}</span>
		{#if value === undefined && pending}
			<span class="skeleton mt-0.5 h-3.5 w-14 rounded-sm"></span>
		{:else}
			<span class={['text-xs leading-4 tabular-nums', tone]}>{value ?? '–'}</span>
		{/if}
	</div>
{/snippet}

<div class="fade-x relative flex h-11 min-w-0 items-center gap-5 overflow-x-auto pr-3 pl-1.5 [scrollbar-width:none]">
	<div class="flex shrink-0 items-center gap-0.5">
		<button
			type="button"
			class={['focus-visible:ring-ring flex size-7 items-center justify-center rounded-md outline-none transition-colors duration-100 focus-visible:ring-2', starred ? 'text-warning' : 'text-muted-foreground hover:text-foreground']}
			aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
			aria-pressed={starred}
			onclick={() => toggleFavourite(market.id)}
		>
			{#if starred}<StarFillIcon class="size-4" aria-hidden="true" />{:else}<StarIcon class="size-4" aria-hidden="true" />{/if}
		</button>
		<MarketSelector {market} {markets} {summaries} {onselect} />
	</div>

	<span class="shrink-0 text-[17px] leading-6 tabular-nums" title="Mark price" {@attach flash(price)}>
		{#if price !== undefined}<Rolling value={fmtPrice(price)} />{:else if pending}<span class="skeleton inline-block h-4 w-20 rounded-sm align-middle"></span>{:else}–{/if}
	</span>

	{@render figure('24h change', change?.text, change?.tone)}
	{@render figure('24h volume', volume)}
	{@render figure('Open interest', openInterest)}
	<div class="flex shrink-0 flex-col justify-center">
		<span class="text-muted-foreground text-[11px] leading-3.5">Funding / countdown</span>
		{#if rate === undefined && pending}
			<span class="skeleton mt-0.5 h-3.5 w-24 rounded-sm"></span>
		{:else}
			<Tooltip>
				<TooltipTrigger class="h-4 min-h-0 w-fit cursor-default gap-1.5 border-0 bg-transparent p-0 text-left text-xs leading-4 tabular-nums outline-none">
					<span class={rate === undefined ? '' : rate < 0 ? 'text-short' : rate > 0 ? 'text-long' : ''}>{rate === undefined ? '–' : fmtPct(rate, 4)}</span>
					<span>{hms(nextFunding - now / 1000)}</span>
				</TooltipTrigger>
				<TooltipContent side="bottom" class="tooltip">
					Paid every {interval === 3600 ? 'hour' : `${Math.round(interval / 60)} minutes`} between longs and shorts: when it's positive, longs pay shorts.
					{#if yearly !== undefined}{fmtPct(yearly)} a year at this rate.{/if}
				</TooltipContent>
			</Tooltip>
		{/if}
	</div>
	{@render figure('Oracle', stats.markPrice && fmtPrice(stats.markPrice.toNumber()))}
</div>
