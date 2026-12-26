<script lang="ts">
	import SwapIcon from '$lib/icons/arrow-left-right-line.svelte'
	import Chart, { type Candle, type UTCTimestamp } from '$lib/components/Chart.svelte'
	import Change from '$lib/components/Change.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TimeChart from '$lib/components/charts/TimeChart.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { curveFor } from '$lib/features/memes/curves'
	import { loadCandles } from '$lib/features/memes/data'
	import type { CandleInterval } from '$lib/features/memes/types'
	import { fetchCandles, RESOLUTIONS } from '$lib/features/trade/candles'
	import { fmtPrice, fmtUsd } from '$lib/format'
	import { resource } from '$lib/resource.svelte'
	import { dayChange, dayLine, dayPrice, keepDays } from '$lib/tokens/day.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { divideSeries, invertCandles } from '../figures'
	import { normalizeDenom } from '../forms'
	import { isDollar, loadHistory, RANGES, type History, type Range } from '../history'

	// The swap's chart, beside the form from 1024px: the pair or one of its tokens, chosen in the title bar.
	//   Pair: with a Helix spot market for the two (either way round), its candles, turned round when the pair is the other way;
	//     without one, a line of the two tokens' USD histories divided.
	//   A token: its USD history as an area; a launchpad coin still on its curve, its candles from the launchpad (market cap).
	// The line under the title bar: the price with its 24 h change, and the market's 24 h high, low and volume when it has one.
	// Loaded with import() by the page: it brings lightweight-charts.
	// Props: from, to (the form's tokens), bind:view ('pair' or a token's denom), class?.
	interface Props {
		from: Token
		to: Token
		view: string
		class?: string
	}
	let { from, to, view = $bindable(), class: className = '' }: Props = $props()

	const SUMMARY_MS = 30_000
	/** Every launch on both launchpads mints 1B tokens: market cap = price × 1e9, as the memes page charts it. */
	const SUPPLY = 1e9
	const CURVE_INTERVALS = (['1m', '5m', '15m', '1h', '4h', '1d'] satisfies CandleInterval[]).map((v) => ({ value: v, label: v }))
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 4 })

	let inverted = $state(false)
	let range = $state<Range>('1d')
	const base = $derived(inverted ? to : from)
	const quote = $derived(inverted ? from : to)
	/** The token the chart shows, or undefined for the pair. */
	const token = $derived(view === base.denom ? base : view === quote.denom ? quote : undefined)

	// A dollar stablecoin's own chart is a flat line at $1: no tab for it.
	const tabs = $derived([{ value: 'pair', label: 'Pair' }, ...[base, quote].filter((t) => !isDollar(t)).map((t) => ({ value: t.denom, label: t.symbol }))])

	// --- The pair's Helix spot market (null when it has none, or the markets can't be read: the line stands in) ---

	const market = resource(
		() => (token ? undefined : `swap:market:${[normalizeDenom(from.denom), normalizeDenom(to.denom)].sort().join('|')}`),
		async () => {
			const { spotMarketFor } = await import('../spot')
			return (await spotMarketFor(from.denom, to.denom).catch(() => undefined)) ?? null
		},
	)
	/** Whether the market quotes the pair the other way round: its candles are turned round. */
	const flip = $derived(!!market.value && normalizeDenom(market.value.baseDenom ?? '') !== normalizeDenom(base.denom))
	const loadMarketCandles = $derived.by(() => {
		const [id, turned] = [market.value?.id, flip]
		return async (resolution: string): Promise<Candle[]> => {
			const candles = id ? await fetchCandles(id, resolution) : []
			return turned ? invertCandles(candles) : candles
		}
	})

	const summary = resource(
		() => (market.value ? `swap:summary:${market.value.id}` : undefined),
		async () => {
			const m = market.value!
			const { fetchSummaries, volumeUsd } = await import('$lib/features/trade/markets')
			const all = await fetchSummaries(undefined, ['spot'])
			const s = all[m.id]
			return s ? { ...s, volumeUsd: volumeUsd(m, all) } : null
		},
		{ every: SUMMARY_MS },
	)
	/** The market's 24 h figures the way the pair reads (each price 1/x when it's turned round). */
	const day = $derived.by(() => {
		const s = summary.value
		if (!s || !(s.price > 0)) return undefined
		if (!flip) return { price: s.price, change: s.change, high: s.high, low: s.low, volume: s.volumeUsd }
		return { price: 1 / s.price, change: s.open > 0 ? s.open / s.price - 1 : undefined, high: s.low > 0 ? 1 / s.low : undefined, low: s.high > 0 ? 1 / s.high : undefined, volume: s.volumeUsd }
	})

	// --- A launchpad coin still on its curve: the launchpad's candles ---

	const curve = resource(
		() => (token?.launchpad && token.erc20 ? `swap:curve:${token.erc20.toLowerCase()}` : undefined),
		async () => {
			const venue = await curveFor(token!.erc20!)
			return venue?.tradable ? { launchId: venue.launchId, quote: tokens.byDenom[venue.quoteDenom]?.symbol ?? '' } : null
		},
	)
	const loadCurve = $derived.by(() => {
		const id = curve.value?.launchId
		return async (interval: string): Promise<Candle[]> =>
			id
				? (await loadCandles(id, interval as CandleInterval)).map((c) => ({
						time: c.time as UTCTimestamp,
						open: Number(c.open) * SUPPLY,
						high: Number(c.high) * SUPPLY,
						low: Number(c.low) * SUPPLY,
						close: Number(c.close) * SUPPLY,
					}))
				: []
	})

	// --- What's drawn ---

	const mode = $derived.by((): 'wait' | 'candles' | 'curve' | 'line' => {
		if (token) {
			if (token.launchpad && token.erc20) return curve.value === undefined && !curve.error ? 'wait' : curve.value ? 'curve' : 'line'
			return 'line'
		}
		if (market.value === undefined && !market.error) return 'wait'
		return market.value ? 'candles' : 'line'
	})

	/** A pair's price over time: its tokens' USD prices divided; a dollar stablecoin without a history counts as $1. */
	function pairSeries(h: History | undefined, b: Token, q: Token): (number | null)[] | undefined {
		const top = h?.prices[b.denom]
		if (!h || !top) return undefined
		const bottom = h.prices[q.denom] ?? (isDollar(q) ? h.times.map(() => 1) : undefined)
		return bottom ? divideSeries(top, bottom) : undefined
	}
	const series = (h: History | undefined) => (token ? h?.prices[token.denom] : pairSeries(h, base, quote))

	const history = resource(
		() => (mode === 'line' ? `swap:history:${(token ? [token.denom] : [base.denom, quote.denom]).join(',')}:${range}` : undefined),
		(signal) => loadHistory(token ? [token.denom] : [base.denom, quote.denom], range, signal),
	)
	const line = $derived(series(history.value))
	// Another range or token keeps the last line, faded, until its own is in.
	let drawn = $state.raw<{ times: number[]; values: (number | null)[] }>()
	$effect(() => {
		if (history.value && line) drawn = { times: history.value.times, values: line }
	})
	const known = $derived((line ?? []).filter((v) => v !== null).length)
	/** The token whose history is missing, for the empty panel. */
	const missing = $derived(token ?? (history.value && !history.value.prices[base.denom] ? base : quote))

	// --- The headline: the price and its 24 h change ---

	keepDays(() => [from.denom, to.denom])
	/** What a token costs now, in USD; a dollar stablecoin nobody has a price of costs $1. */
	const costs = (t: Token) => tokens.prices[t.denom] ?? dayPrice(t.denom) ?? t.priceUsd ?? (isDollar(t) ? 1 : undefined)
	/** The pair's 24 h change, from its tokens' own (a dollar stablecoin without a history hasn't moved). */
	const pairChange = $derived.by(() => {
		const [top, bottom] = [dayChange(base.denom), dayChange(quote.denom) ?? (isDollar(quote) ? 0 : undefined)]
		return top === undefined || bottom === undefined ? undefined : (1 + top) / (1 + bottom) - 1
	})
	const headline = $derived.by(() => {
		if (!token && mode === 'candles') return day ? { price: day.price, change: day.change } : undefined
		if (token) return { price: costs(token), change: dayChange(token.denom) }
		const [top, bottom] = [costs(base), costs(quote)]
		return { price: top && bottom ? top / bottom : undefined, change: pairChange }
	})
	const usd = (v: number) => `$${fmtPrice(v)}`
	const inQuote = (v: number) => `${fmtPrice(v)} ${quote.symbol}`

	const quiet = 'focus-visible:ring-ring h-6 rounded-sm px-2 text-xs font-medium tabular-nums outline-none transition-colors focus-visible:ring-2'
</script>

<Section class="flex h-[30rem] flex-col {className}">
	{#snippet header()}
		<div class="flex min-w-0 items-center gap-2">
			<span class="flex shrink-0 items-center">
				<TokenIcon token={base} />
				<TokenIcon token={quote} class="ring-card -ml-1.5 ring-2" />
			</span>
			<h2 class="truncate font-medium">{base.symbol} <span class="text-muted-foreground font-normal">/</span> {quote.symbol}</h2>
			<button
				type="button"
				class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring -ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-sm outline-none transition-colors duration-100 focus-visible:ring-2"
				aria-label="Turn the pair round"
				title="Turn the pair round"
				onclick={() => (inverted = !inverted)}
			>
				<SwapIcon class="size-3.5" aria-hidden="true" />
			</button>
		</div>
	{/snippet}
	{#snippet actions()}
		{#if tabs.length > 1}<SegmentedTabs size="text" class="-my-[3px]" label="What the chart shows" options={tabs} bind:value={view} />{/if}
	{/snippet}

	<div class="flex h-12 shrink-0 items-center gap-x-5 px-3 tabular-nums @container">
		<span class="flex min-w-0 items-baseline gap-2">
			{#if headline?.price !== undefined}
				<span class="flex items-baseline gap-1 text-[20px] leading-7">
					{#if token}<span class="text-muted-foreground text-[0.7em]">$</span>{/if}
					<Rolling value={fmtPrice(headline.price)} />
					{#if !token}<span class="text-muted-foreground text-xs">{quote.symbol}</span>{/if}
				</span>
				<Change value={headline.change} />
			{:else if mode === 'wait' || (mode === 'candles' && !summary.error) || dayLine(base.denom) === undefined}
				<span class="skeleton h-5 w-28 rounded"></span>
			{:else}
				<span class="text-muted-foreground text-[20px] leading-7">–</span>
			{/if}
		</span>
		{#if !token && mode === 'candles' && day}
			<dl class="ml-auto flex shrink-0 gap-x-5 text-xs leading-4">
				{#each [['24h high', day.high], ['24h low', day.low]] as [label, value] (label)}
					<div class="flex flex-col @max-[30rem]:hidden">
						<dt class="text-muted-foreground">{label}</dt>
						<dd>{fmtPrice(value as number | undefined)}</dd>
					</div>
				{/each}
				{#if day.volume !== undefined}
					<div class="flex flex-col">
						<dt class="text-muted-foreground">24h volume</dt>
						<dd>{fmtUsd(day.volume, { compact: true })}</dd>
					</div>
				{/if}
			</dl>
		{/if}
	</div>

	<div class="relative flex min-h-0 flex-1 flex-col">
		{#if mode === 'wait'}
			<span class="skeleton absolute inset-x-3 top-9 bottom-3 rounded" role="status" aria-label="Loading"></span>
		{:else if mode === 'candles' && market.value}
			<Chart source="{market.value.id}|{flip}" load={loadMarketCandles} intervals={RESOLUTIONS} start="60" label="{base.symbol}/{quote.symbol} price chart" class="min-h-0 flex-1" />
		{:else if mode === 'curve' && curve.value}
			<Chart
				source={curve.value.launchId}
				load={loadCurve}
				intervals={CURVE_INTERVALS}
				start="15m"
				label="{token?.symbol} market cap chart"
				title="Market cap{curve.value.quote ? `, ${curve.value.quote}` : ''}"
				every={30_000}
				formatPrice={(v) => compact.format(v)}
				class="min-h-0 flex-1"
			/>
		{:else}
			<div class="flex h-9 shrink-0 items-center justify-end px-3">
				<div class="-mr-2 flex items-center gap-0.5" role="group" aria-label="Range">
					{#each RANGES as r (r.value)}
						<button
							type="button"
							class={[quiet, r.value === range ? 'text-foreground' : 'text-muted-foreground hover:text-foreground']}
							aria-pressed={r.value === range}
							onclick={() => (range = r.value)}
						>
							{r.label}
						</button>
					{/each}
				</div>
			</div>
			<div class="relative min-h-0 flex-1 px-3 pb-2">
				{#if history.error && !history.value}
					<LoadError what="the price history" error={history.error} onretry={() => history.refresh()} class="absolute inset-0 justify-center" />
				{:else if history.value && known < 2}
					<p class="text-muted-foreground absolute inset-0 flex items-center justify-center">No price history for {missing.symbol}</p>
				{:else}
					<TimeChart
						label={token ? `${token.symbol} price in USD` : `${base.symbol}/${quote.symbol} price`}
						times={drawn?.times ?? []}
						series={[{ id: 'price', label: token ? token.symbol : `${base.symbol}/${quote.symbol}`, values: drawn?.values ?? [] }]}
						kind={token ? 'area' : 'line'}
						tone="change"
						height={318}
						format={token ? usd : inQuote}
						axis={fmtPrice}
						loading={!history.value || history.loading}
					/>
				{/if}
			</div>
		{/if}
	</div>
</Section>
