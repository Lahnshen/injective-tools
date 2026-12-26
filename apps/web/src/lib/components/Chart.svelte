<script lang="ts" module>
	import type { CandlestickData, Time, UTCTimestamp } from 'lightweight-charts'

	/** A candle: time in seconds (UTC), OHLC prices as numbers and what traded in it, in the quote token (display only, never sent on chain). */
	export type Candle = CandlestickData<Time> & { volume?: number }
	export type { UTCTimestamp }
	/** A dashed line across the chart at a price, labelled on the price axis (a position's entry, its liquidation…). */
	export type PriceLine = { price: number; title: string; tone: 'muted' | 'warning' }

	/** A theme color as rgba(): lightweight-charts can't read oklch(), so the browser converts it on a 1×1 canvas. */
	function themeColor(variable: string): string {
		const probe = document.createElement('span')
		probe.style.color = `var(${variable})`
		document.body.append(probe)
		const color = getComputedStyle(probe).color
		probe.remove()
		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
		if (!ctx) return color
		ctx.fillStyle = color
		ctx.fillRect(0, 0, 1, 1)
		const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
		return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`
	}

	/** An rgba() colour at a share of its own strength. */
	const fainter = (rgba: string, share: number) => rgba.replace(/[\d.]+\)$/, (a) => `${(parseFloat(a) * share).toFixed(3)})`)

	/** Volume in short: 12.3K, 4.5M. */
	const compact = (v: number) => Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v)
</script>

<script lang="ts">
	import {
		AreaSeries,
		CandlestickSeries,
		ColorType,
		createChart,
		CrosshairMode,
		HistogramSeries,
		LineStyle,
		type AutoscaleInfo,
		type IChartApi,
		type IPriceLine,
		type ISeriesApi,
		type MouseEventParams,
	} from 'lightweight-charts'
	import { onMount, type Snippet } from 'svelte'
	import { fmtPct, fmtPrice } from '$lib/format'
	import { poll, withTimeout } from '$lib/poll'
	import { cn } from '$lib/utils'
	import LoadError from './LoadError.svelte'

	// A candle chart in the theme's colors, with its timeframes as quiet text buttons above it. It loads its candles itself,
	// again and again while the tab is visible. A refresh keeps the user's zoom; another timeframe (the last one's candles
	// stay, faded, until the new ones are in) or another source shows everything. No frame: it fills its container.
	// Volume shows as bars along the bottom. The candle under the crosshair (else the latest) is written out: O H L C, its
	// change, its volume, on the timeframes' line, or over the chart where that line has no room for it.
	// Props: source (what's charted, e.g. a market id), load(interval) (its candles, oldest first, each time once),
	// intervals, start (the interval it opens with), oninterval?(value) (another one was chosen), label (accessible name), title? (muted, above it at the left), every?
	// (ms between refreshes, default 15 s), lines?, formatPrice? (axis and crosshair), volume? (default: when the candles
	// carry it), bind:kind? ('candles' default | 'line': an area of the closes), tools? (snippet right of the timeframes),
	// class? (give it a height).
	interface Props {
		source: string
		load: (interval: string) => Promise<Candle[]>
		intervals: { value: string; label: string }[]
		start: string
		oninterval?: (value: string) => void
		label: string
		title?: string
		every?: number
		lines?: PriceLine[]
		formatPrice?: (price: number) => string
		volume?: boolean
		kind?: 'candles' | 'line'
		tools?: Snippet
		class?: string
	}
	let {
		source,
		load,
		intervals,
		start,
		oninterval,
		label,
		title,
		every = 15_000,
		lines = [],
		formatPrice = fmtPrice,
		volume,
		kind = $bindable('candles'),
		tools,
		class: className = '',
	}: Props = $props()

	// svelte-ignore state_referenced_locally
	let interval = $state(start)
	/** The last candles that came, and what they're of. */
	let shown = $state.raw<{ source: string; interval: string; candles: Candle[] }>()
	let error = $state('')
	let attempt = $state(0)

	$effect(() => {
		const [of, at] = [source, interval]
		void attempt
		error = ''
		let alive = true
		const stop = poll(async () => {
			try {
				// Injective's indexer sometimes stalls a connection: a request that hangs counts as failed, so the chart says so.
				const candles = await withTimeout(load(at), 12_000)
				if (!alive) return
				shown = { source: of, interval: at, candles }
				error = ''
			} catch (err) {
				if (alive) error = err instanceof Error ? err.message : 'The request failed.'
			}
		}, every)
		return () => {
			alive = false
			stop()
		}
	})

	/** Another source's candles never show, not even while this one's load. */
	const candles = $derived(shown?.source === source ? shown.candles : [])
	const current = $derived(shown?.source === source && shown.interval === interval)

	// --- The chart ---

	let container = $state<HTMLDivElement>()
	let chart = $state<IChartApi>()
	let series = $state<ISeriesApi<'Candlestick'>>()
	let closes = $state<ISeriesApi<'Area'>>()
	let volumes = $state<ISeriesApi<'Histogram'>>()
	/** The candle under the crosshair, if any. */
	let hovered = $state.raw<Candle>()
	// Bumped when the theme changes, so colors are read again.
	let theme = $state(0)

	/**
	 * The prices the axis spans, widened until its labels differ: a price that hardly moved is drawn flat, not as a big swing
	 * with "$3.73K" on every line.
	 */
	function legible(original: () => AutoscaleInfo | null): AutoscaleInfo | null {
		const info = original()
		if (!info?.priceRange) return info
		let { minValue, maxValue } = info.priceRange
		for (let i = 0; i < 24; i++) {
			const labels = [0, 1, 2, 3, 4].map((k) => formatPrice(minValue + ((maxValue - minValue) * k) / 4))
			if (new Set(labels).size === labels.length) break
			const more = Math.max(maxValue - minValue, Math.abs(maxValue) * 1e-6) / 2
			minValue -= more
			maxValue += more
		}
		return { ...info, priceRange: { minValue, maxValue } }
	}

	onMount(() => {
		chart = createChart(container!, {
			autoSize: true,
			localization: { locale: 'en-US' }, // months as everywhere else in the app ("Sep")
			crosshair: { mode: CrosshairMode.Normal },
			rightPriceScale: { borderVisible: false, entireTextOnly: true },
			// Resizing keeps the same span of time in view, so a phone rotated or a panel widened doesn't leave the bars bunched up.
			// A handful of candles stand at the right at their usual width, instead of one block each. The room after the last
			// one is for half of its time label, which is centred under it.
			timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, lockVisibleTimeRangeOnResize: true, maxBarSpacing: 24, rightOffsetPixels: 18 },
			handleScale: { axisPressedMouseMove: { time: true, price: false } },
		})
		// The tiny minMove: with a larger one the axis rounds tiny prices to 0 before formatting them.
		const priceFormat = { type: 'custom', formatter: formatPrice, minMove: 1e-12 } as const
		series = chart.addSeries(CandlestickSeries, { borderVisible: false, priceFormat, autoscaleInfoProvider: legible })
		closes = chart.addSeries(AreaSeries, { lineWidth: 2, priceFormat, visible: false, crosshairMarkerRadius: 3, autoscaleInfoProvider: legible })
		// Volume on a scale of its own, without labels, in the bottom fifth.
		volumes = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', lastValueVisible: false, priceLineVisible: false, priceFormat: { type: 'volume' } })
		chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 }, visible: false })
		const follow = (param: MouseEventParams) => {
			const at = param.time === undefined ? undefined : candles.find((c) => c.time === param.time)
			hovered = at
		}
		chart.subscribeCrosshairMove(follow)
		const watcher = new MutationObserver(() => theme++)
		watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
		return () => {
			watcher.disconnect()
			chart?.unsubscribeCrosshairMove(follow)
			chart?.remove()
			chart = series = closes = volumes = undefined
		}
	})

	const colors = $derived.by(() => {
		void theme
		if (!chart) return undefined
		return {
			muted: themeColor('--muted-foreground'),
			warning: themeColor('--warning'),
			long: themeColor('--long'),
			short: themeColor('--short'),
			line: themeColor('--chart-1'),
			// Hairlines at half strength.
			grid: fainter(themeColor('--border'), 0.5),
		}
	})

	const showVolume = $derived(volume ?? candles.some((c) => c.volume !== undefined))

	$effect(() => {
		if (!chart || !series || !closes || !colors) return
		const { muted, long, short, grid, line } = colors
		chart.applyOptions({
			layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: muted, fontSize: 11, fontFamily: getComputedStyle(container!).fontFamily },
			grid: { vertLines: { color: grid }, horzLines: { color: grid } },
			crosshair: { vertLine: { color: muted, labelBackgroundColor: muted }, horzLine: { color: muted, labelBackgroundColor: muted } },
		})
		series.applyOptions({ upColor: long, downColor: short, wickUpColor: long, wickDownColor: short })
		closes.applyOptions({ lineColor: line, topColor: fainter(line, 0.12), bottomColor: fainter(line, 0) })
	})

	$effect(() => {
		if (!chart || !series || !closes || !volumes) return
		series.applyOptions({ visible: kind === 'candles' })
		closes.applyOptions({ visible: kind === 'line' })
		volumes.applyOptions({ visible: showVolume })
		// Room under the prices for the volume bars.
		chart.priceScale('right').applyOptions({ scaleMargins: showVolume ? { top: 0.12, bottom: 0.24 } : { top: 0.1, bottom: 0.08 } })
	})

	let fitted = ''
	$effect(() => {
		if (!series || !closes || !volumes || !colors) return
		series.setData(candles)
		closes.setData(candles.map((c) => ({ time: c.time, value: c.close })))
		const [up, down] = [fainter(colors.long, 0.25), fainter(colors.short, 0.25)]
		volumes.setData(candles.map((c) => ({ time: c.time, value: c.volume ?? 0, color: c.close >= c.open ? up : down })))
		const what = shown && candles.length ? `${shown.source} ${shown.interval}` : ''
		if (what && what !== fitted) chart?.timeScale().fitContent()
		fitted = what
	})

	$effect(() => {
		// On the series that shows, so the lines show with it.
		const on = kind === 'line' ? closes : series
		if (!on || !colors) return
		const made: IPriceLine[] = lines
			.filter((l) => Number.isFinite(l.price) && l.price > 0)
			.map((l) => on.createPriceLine({ price: l.price, title: l.title, color: colors[l.tone], lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }))
		return () => {
			for (const line of made) on.removePriceLine(line)
		}
	})

	/** The legend's candle: the one under the crosshair, else the latest. */
	const legend = $derived(hovered ?? candles.at(-1))
	const legendChange = $derived(legend && legend.open ? (legend.close - legend.open) / legend.open : undefined)
</script>

{#snippet figures(at: Candle)}
	<span>O <span class="text-foreground">{formatPrice(at.open)}</span></span>
	<span>H <span class="text-foreground">{formatPrice(at.high)}</span></span>
	<span>L <span class="text-foreground">{formatPrice(at.low)}</span></span>
	<span>C <span class="text-foreground">{formatPrice(at.close)}</span></span>
	{#if legendChange !== undefined}
		<span class={legendChange > 0 ? 'text-long' : legendChange < 0 ? 'text-short' : ''}>{legendChange > 0 ? '+' : legendChange < 0 ? '−' : ''}{fmtPct(Math.abs(legendChange))}</span>
	{/if}
	{#if showVolume && at.volume !== undefined}<span>Vol <span class="text-foreground">{compact(at.volume)}</span></span>{/if}
{/snippet}

<section class={cn('@container flex min-w-0 flex-col', className)} aria-label={label}>
	<div class="flex h-9 shrink-0 items-center gap-4 px-3">
		{#if title}<span class="text-muted-foreground truncate text-xs">{title}</span>{/if}
		{#if legend}
			<!-- One line high: a figure there is no room for wraps out of sight, whole. -->
			<p class="text-muted-foreground flex h-4 min-w-0 flex-1 flex-wrap gap-x-2.5 overflow-hidden text-xs leading-4 whitespace-nowrap tabular-nums @max-[36rem]:hidden">{@render figures(legend)}</p>
		{/if}
		<!-- -mr: the last label ends where the text above it does (a tool's icon stands 5px inside its button). -->
		<div class={['ml-auto flex shrink-0 items-center gap-2', tools ? '-mr-[5px]' : '-mr-2']}>
			<div class="flex shrink-0 items-center gap-0.5" role="group" aria-label="Timeframe">
				{#each intervals as i (i.value)}
					<button
						type="button"
						class={[
							'focus-visible:ring-ring h-6 rounded-sm px-2 text-xs font-medium tabular-nums outline-none transition-colors focus-visible:ring-2',
							i.value === interval ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
						]}
						aria-pressed={i.value === interval}
						onclick={() => {
							interval = i.value
							oninterval?.(i.value)
						}}
					>
						{i.label}
					</button>
				{/each}
			</div>
			{#if tools}<div class="flex shrink-0 items-center gap-0.5">{@render tools()}</div>{/if}
		</div>
	</div>
	<div class="relative min-h-0 flex-1">
		<!-- contain: its width comes from the layout, never from the canvas, so it can shrink with its container. -->
		<div bind:this={container} class={['size-full min-w-0 transition-opacity [contain:inline-size]', !candles.length ? 'invisible' : !current && 'opacity-50']}></div>
		{#if legend && candles.length}
			<p class="text-muted-foreground pointer-events-none absolute top-1 left-3 z-10 flex flex-wrap gap-x-2 pr-20 text-[11px] leading-4 tabular-nums @min-[36rem]:hidden">{@render figures(legend)}</p>
		{/if}
		{#if !current && error}
			<LoadError what="the price history" {error} onretry={() => attempt++} class="bg-card absolute inset-0 justify-center" />
		{:else if !current && !candles.length}
			<span class="skeleton absolute inset-x-3 inset-y-0 rounded" role="status" aria-label="Loading"></span>
		{:else if !candles.length}
			<p class="text-muted-foreground absolute inset-0 flex items-center justify-center">No trades yet</p>
		{/if}
	</div>
</section>
