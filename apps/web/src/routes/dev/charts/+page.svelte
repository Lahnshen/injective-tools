<script lang="ts">
	// Every chart of the kit with sample data, in every state, for checking the look in both themes and at phone width,
	// and for watching LiveBars and TimeChart run for a while (their data changes on timers here).
	import { onMount } from 'svelte'
	import Chart, { type Candle, type UTCTimestamp } from '$lib/components/Chart.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import BarList from '$lib/components/charts/BarList.svelte'
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import { seriesColor } from '$lib/components/charts/colors'
	import Donut from '$lib/components/charts/Donut.svelte'
	import LiveBars from '$lib/components/charts/LiveBars.svelte'
	import Spark from '$lib/components/charts/Spark.svelte'
	import TimeChart from '$lib/components/charts/TimeChart.svelte'
	import { fmtAmount, fmtUsd } from '$lib/format'

	/** The same "random" numbers on every load, so pictures compare. */
	function random(seed: number) {
		return () => {
			seed = (seed * 1664525 + 1013904223) % 4294967296
			return seed / 4294967296
		}
	}
	/** A walk of `n` values from `start`, each a few percent from the last. */
	function walk(n: number, start: number, seed: number, swing = 0.04) {
		const next = random(seed)
		let v = start
		return Array.from({ length: n }, () => (v = Math.max(0, v * (1 + (next() - 0.48) * swing))))
	}
	const HOUR = 3_600_000
	const DAY = 24 * HOUR
	const now = Math.floor(Date.now() / HOUR) * HOUR
	const times = (n: number, step: number) => Array.from({ length: n }, (_, i) => now - (n - 1 - i) * step)

	// --- A card with ranges ---
	const RANGES = [
		{ value: '1d', label: '1D' },
		{ value: '7d', label: '7D' },
		{ value: '30d', label: '30D' },
		{ value: '1y', label: '1Y' },
	]
	const SPANS: Record<string, [n: number, step: number, period: string]> = { '1d': [24, HOUR, '24 hours'], '7d': [168, HOUR, '7 days'], '30d': [30, DAY, '30 days'], '1y': [365, DAY, '1 year'] }
	let range = $state('30d')
	let cardLoading = $state(false)
	let card = $state.raw({ times: times(30, DAY), values: walk(30, 1200, 7) as (number | null)[] })
	// Another range loads for a moment (the old one stays, faded), then fades over.
	let shownRange = $state('30d')
	$effect(() => {
		if (range === shownRange) return
		const [n, step] = SPANS[range]
		cardLoading = true
		const id = setTimeout(() => {
			card = { times: times(n, step), values: walk(n, 1200, n) }
			shownRange = range
			cardLoading = false
		}, 700)
		return () => clearTimeout(id)
	})
	const cardValues = $derived(card.values.filter((v): v is number => v !== null))

	// --- Live data: a value that moves every 2 s, blocks every 600 ms, a ranking that shuffles ---
	let live = $state.raw({ times: times(60, 60_000), values: walk(60, 50, 3, 0.02) })
	let blocks = $state.raw<{ id: number; value: number; title: string; tone?: 'strong' }[]>([])
	let ranking = $state.raw(['INJ', 'USDT', 'USDC', 'WETH', 'ATOM', 'TIA'].map((label, i) => ({ id: label, label, value: 1000 / (i + 1), sub: i === 0 ? 'Injective' : undefined })))
	let running = $state(true)
	let activeBlock = $state<number | string>()

	onMount(() => {
		const next = random(11)
		let height = 120_000_000
		const seed = Array.from({ length: 200 }, () => ({ id: ++height, value: Math.round(next() ** 3 * 120), title: '' }))
		blocks = seed.map((b) => ({ ...b, title: `Block ${b.id}: ${b.value} txs` }))
		const feed = setInterval(() => {
			if (!running) return
			const value = Math.round(next() ** 3 * 120)
			const block = { id: ++height, value, title: `Block ${height}: ${value} txs`, ...(value > 90 && { tone: 'strong' as const }) }
			// Kept short: the strip only ever shows what fits.
			blocks = [...blocks.slice(-299), block]
		}, 600)
		const tick = setInterval(() => {
			if (!running) return
			const last = live.values.at(-1)!
			live = { times: [...live.times.slice(1), live.times.at(-1)! + 60_000], values: [...live.values.slice(1), Math.max(1, last * (1 + (next() - 0.5) * 0.06))] }
			ranking = ranking.map((r) => ({ ...r, value: Math.max(10, r.value * (0.7 + next() * 0.6)) }))
		}, 2000)
		return () => {
			clearInterval(feed)
			clearInterval(tick)
		}
	})

	// --- Fixed samples ---
	const year = { times: times(365, DAY), values: walk(365, 20, 5) }
	const many = { times: times(2000, 15 * 60_000), values: walk(2000, 25, 9, 0.02) }
	const gaps = { times: times(48, HOUR), values: walk(48, 300, 4).map((v, i) => ((i > 10 && i < 16) || i === 30 || i === 32 ? null : v)) }
	const pnl = { times: times(30, DAY), values: walk(30, 1, 8, 1).map((v, i) => (v - 1) * 4000 - i * 40) }
	const flat = { times: times(14, DAY), values: Array.from({ length: 14 }, () => 42) }
	const stacked = { times: times(30, DAY), a: walk(30, 400, 12, 0.3), b: walk(30, 200, 13, 0.3), c: walk(30, 120, 14, 0.3) }
	const multi = { times: times(90, DAY), a: walk(90, 100, 21), b: walk(90, 100, 22), c: walk(90, 100, 23) }

	const sparks = [
		{ name: 'Up', values: walk(48, 10, 31) },
		{ name: 'Down', values: walk(48, 10, 32).map((v, i) => v - i * 0.08) },
		{ name: 'Flat', values: [3, 3, 3, 3, 3] },
		{ name: 'Gaps', values: [4, 5, null, 6, 5.5, 7, null, null, 6, 8] },
		{ name: 'One value', values: [5] },
	]

	const parts = [
		{ id: 'inj', label: 'INJ', value: 5400 },
		{ id: 'usdt', label: 'USDT', value: 2100 },
		{ id: 'weth', label: 'WETH', value: 900 },
		{ id: 'atom', label: 'ATOM', value: 400 },
		{ id: 'tia', label: 'TIA', value: 220 },
		{ id: 'hinj', label: 'hINJ', value: 150 },
		{ id: 'dust', label: 'Dust', value: 20 },
		{ id: 'other', label: 'Other', value: 300 },
	]
	let activePart = $state<string>()

	// --- Candles with volume ---
	const candles: Candle[] = (() => {
		const next = random(41)
		let close = 24
		return times(200, HOUR).map((t) => {
			const open = close
			close = Math.max(1, open * (1 + (next() - 0.5) * 0.04))
			const [hi, lo] = [Math.max(open, close) * (1 + next() * 0.01), Math.min(open, close) * (1 - next() * 0.01)]
			return { time: (t / 1000) as UTCTimestamp, open, high: hi, low: lo, close, volume: next() ** 2 * 50_000 }
		})
	})()
	let candleKind = $state<'candles' | 'line'>('candles')
	const count = (v: number) => fmtAmount(v, 3)
</script>

{#snippet heading(text: string)}
	<h2 class="text-muted-foreground px-0.5 text-xs leading-4">{text}</h2>
{/snippet}

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6">
	<div class="flex items-center justify-between gap-3">
		<h1 class="font-title text-[26px] leading-8">Charts</h1>
		<label class="text-muted-foreground flex items-center gap-2 text-xs"><input type="checkbox" bind:checked={running} /> Live data</label>
	</div>

	<section class="flex flex-col gap-1.5">
		{@render heading('ChartCard: ranges (another range loads, then fades over), hover moves the figure; partial last day')}
		<ChartCard
			title="Net worth"
			info="What every token you hold is worth, at today's prices."
			value={fmtUsd(cardValues.at(-1))}
			change={(cardValues.at(-1)! - cardValues[0]) / cardValues[0]}
			period={SPANS[shownRange][2]}
			ranges={RANGES}
			bind:range
			times={card.times}
			series={[{ id: 'worth', label: 'Net worth', values: card.values }]}
			tone="change"
			partial
			loading={cardLoading}
		/>
	</section>

	<div class="grid gap-3 md:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Live: moves over every 2 s')}
			<ChartCard title="Price" value={fmtUsd(live.values.at(-1))} period="Last hour" times={live.times} series={[{ id: 'p', label: 'Price', values: live.values }]} kind="line" height={140} />
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Error')}
			<ChartCard title="Volume" value="–" period="30 days" times={[]} series={[]} height={140} error="The indexer didn't answer." onretry={() => {}} />
		</section>
	</div>

	<div class="grid gap-3 md:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Loading, nothing yet')}
			<Section title="Loading"><div class="p-3"><TimeChart label="Loading" times={[]} series={[]} loading /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Loading, something shown (faded)')}
			<Section title="Refreshing"><div class="p-3"><TimeChart label="Refreshing" times={year.times} series={[{ id: 'y', label: 'TVL', values: year.values }]} loading /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('One point')}
			<Section title="One point"><div class="p-3"><TimeChart label="One point" times={[now]} series={[{ id: 'one', label: 'Value', values: [123.45] }]} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('All equal')}
			<Section title="All equal"><div class="p-3"><TimeChart label="All equal" times={flat.times} series={[{ id: 'f', label: 'Value', values: flat.values }]} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Nulls: gaps in the line')}
			<Section title="Gaps"><div class="p-3"><TimeChart label="Gaps" times={gaps.times} series={[{ id: 'g', label: 'Value', values: gaps.values }]} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Negative values, tone change, line')}
			<Section title="P&L"><div class="p-3"><TimeChart label="Profit and loss" times={pnl.times} series={[{ id: 'pnl', label: 'P&L', values: pnl.values }]} kind="line" tone="change" zero /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('A year of days')}
			<Section title="A year"><div class="p-3"><TimeChart label="A year of days" times={year.times} series={[{ id: 'y', label: 'TVL', values: year.values }]} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('2,000 points (thinned to the pixels)')}
			<Section title="2,000 points"><div class="p-3"><TimeChart label="2,000 points" times={many.times} series={[{ id: 'm', label: 'Price', values: many.values }]} format={(v) => fmtAmount(v, 4)} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Bars, stacked, partial last')}
			<Section title="Fees">
				<div class="p-3">
					<TimeChart
						label="Fees"
						kind="bars"
						partial
						times={stacked.times}
						series={[
							{ id: 'a', label: 'Spot', values: stacked.a },
							{ id: 'b', label: 'Perps', values: stacked.b },
							{ id: 'c', label: 'Swap', values: stacked.c },
						]}
					/>
				</div>
			</Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Bars, one series, 2,000 (1px)')}
			<Section title="Transactions"><div class="p-3"><TimeChart label="Transactions" kind="bars" times={many.times} series={[{ id: 'm', label: 'Txs', values: many.values }]} format={count} axis={count} /></div></Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Lines, three series')}
			<Section title="Prices">
				<div class="p-3">
					<TimeChart
						label="Prices"
						kind="line"
						times={multi.times}
						series={[
							{ id: 'a', label: 'INJ', values: multi.a },
							{ id: 'b', label: 'ATOM', values: multi.b },
							{ id: 'c', label: 'TIA', values: multi.c },
						]}
						format={(v) => fmtAmount(v, 4)}
					/>
				</div>
			</Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('No axes, small')}
			<Section title="Shape only"><div class="p-3"><TimeChart label="Shape only" axes={false} height={64} times={year.times} series={[{ id: 'y', label: 'TVL', values: year.values }]} tone="change" /></div></Section>
		</section>
	</div>

	<div class="grid gap-3 md:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Spark')}
			<Section title="Sparks">
				{#each sparks as s (s.name)}
					<div class="flex h-10 items-center justify-between gap-3 border-b px-3.5 last:border-b-0">
						<span>{s.name}</span>
						<div class="flex items-center gap-3">
							<Spark values={s.values} />
							<Spark values={s.values} tone="muted" area />
						</div>
					</div>
				{/each}
				<div class="flex flex-col gap-1 px-3.5 py-2.5">
					<span class="text-muted-foreground text-xs">fill, area, plain</span>
					<Spark values={sparks[0].values} fill area tone="plain" height={40} label="Price, 2 days" />
				</div>
			</Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('Donut with a legend (hover either)')}
			<Section title="Holdings">
				<div class="flex flex-wrap items-center gap-6 p-3.5">
					<Donut {parts} label="Holdings" bind:active={activePart} />
					<ul class="flex min-w-40 flex-1 flex-col">
						{#each parts as p, i (p.id)}
							<li
								class={['flex h-7 items-center gap-2 transition-opacity', activePart && activePart !== p.id && 'opacity-50']}
								onpointerenter={() => (activePart = p.id)}
								onpointerleave={() => (activePart = undefined)}
							>
								<span class="size-2 shrink-0 rounded-[1px]" style:background={seriesColor(i)}></span>
								<span class="flex-1 truncate">{p.label}</span>
								<span class="tabular-nums">{fmtUsd(p.value)}</span>
							</li>
						{/each}
					</ul>
					<Donut parts={[{ id: 'a', label: 'Staked', value: 1 }]} label="One part" size={96} width={10} />
					<Donut parts={[]} label="Empty" size={96} width={10} />
				</div>
			</Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('LiveBars: a block every 600 ms')}
			<Section title="Blocks" info="Each bar is a block, as high as its transactions.">
				<div class="flex flex-col gap-2 p-3.5">
					<LiveBars items={blocks} label="Latest blocks" bind:active={activeBlock} />
					<p class="text-muted-foreground h-4 text-xs tabular-nums">{activeBlock ? `Block ${activeBlock}` : `${blocks.length} blocks kept`}</p>
					<LiveBars items={blocks} label="Latest blocks, taller" height={80} slot={4} />
				</div>
			</Section>
		</section>
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('BarList: shuffles every 2 s')}
			<Section title="Volume by token">
				<BarList items={ranking} label="Volume by token" total={ranking.reduce((s, r) => s + r.value, 0)} />
			</Section>
		</section>
	</div>

	<section class="flex flex-col gap-1.5">
		{@render heading('Candles with volume, a candles/line switch in the tools slot')}
		<div class="surface overflow-clip">
			<Chart source="demo" load={async () => candles} intervals={[{ value: '60', label: '1h' }, { value: '240', label: '4h' }]} start="60" label="Demo chart" title="INJ/USDT" lines={[{ price: 24, title: 'Entry', tone: 'muted' }]} bind:kind={candleKind} class="h-96">
				{#snippet tools()}
					<SegmentedTabs bind:value={candleKind} options={[{ value: 'candles', label: 'Candles' }, { value: 'line', label: 'Line' }]} label="Chart kind" size="sm" />
				{/snippet}
			</Chart>
		</div>
	</section>
</div>
