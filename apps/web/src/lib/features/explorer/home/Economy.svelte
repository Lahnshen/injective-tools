<script lang="ts">
	// The economy over the range: INJ's price (with its market cap, staked share and staking APR under it), the value
	// locked in Injective's apps, and the stablecoins on it. "All" shows the year the sources keep.
	// Props: economy (its answer), error + onretry, range, apr (the staking APR from /api/stake when the answer has none).
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import { change } from '$lib/components/charts/scale'
	import { fmtPct, fmtUsd } from '$lib/format'
	import FooterFigures from './FooterFigures.svelte'
	import { lastDays, period, type Range } from './ranges'
	import type { Economy, Point } from './types'

	interface Props {
		economy: Economy | undefined
		error: string
		onretry: () => void
		range: Range
		apr: number | undefined
	}
	let { economy, error, onretry, range, apr }: Props = $props()

	const HEIGHT = 132
	const compact = (v: number) => fmtUsd(v, { compact: true })
	const failed = $derived(economy ? undefined : error || undefined)

	function chart(history: Point[] | undefined) {
		const points = history ? lastDays(history, range) : []
		const values = points.map((p) => p[1])
		return {
			times: points.map((p) => p[0]),
			values,
			change: change(values),
			period: points.length ? period(points.length) : '',
			high: values.length ? Math.max(...values) : undefined,
			low: values.length ? Math.min(...values) : undefined,
		}
	}
	const inj = $derived(chart(economy?.inj.history))
	const tvl = $derived(chart(economy?.tvl?.history))
	const stable = $derived(chart(economy?.stablecoins?.history))
	const injApr = $derived(economy?.inj.apr ?? apr)
	/** The range's highest and lowest, under the charts that have no figures of their own: the three boxes end level. */
	const span = (c: { high?: number; low?: number }) => [
		{ label: 'High', value: c.high === undefined ? (economy || failed ? '–' : '') : compact(c.high) },
		{ label: 'Low', value: c.low === undefined ? (economy || failed ? '–' : '') : compact(c.low) },
	]
	/** A source the answer left out: a line that says so, with Retry. */
	const missing = (part: unknown) => (economy && !part ? 'The source didn’t answer.' : failed)
</script>

<div class="grid gap-3 lg:grid-cols-2 xl:grid-cols-3 lg:max-xl:[&>:last-child]:col-span-2">
	<ChartCard
		title="INJ price"
		value={economy ? fmtUsd(economy.inj.price) : '–'}
		change={inj.change}
		period={inj.period}
		times={inj.times}
		series={[{ id: 'inj', label: 'INJ', values: inj.values }]}
		height={HEIGHT}
		tone="change"
		loading={!economy && !failed}
		error={failed}
		{onretry}
	>
		{#snippet footer()}
			<FooterFigures
				items={[
					{ label: 'Market cap', value: economy ? compact(economy.inj.marketCap) : failed ? '–' : '', title: economy ? fmtUsd(economy.inj.marketCap) : undefined },
					{ label: 'Staked', value: economy ? fmtPct(economy.inj.stakedShare, 1) : failed ? '–' : '' },
					{ label: 'Staking APR', value: injApr === undefined ? (economy || failed ? '–' : '') : fmtPct(injApr, 2) },
				]}
			/>
		{/snippet}
	</ChartCard>
	<ChartCard
		title="Value locked"
		info="Funds in Injective’s apps, counted by DefiLlama"
		value={economy?.tvl ? compact(economy.tvl.now) : '–'}
		change={tvl.change}
		period={tvl.period}
		times={tvl.times}
		series={[{ id: 'tvl', label: 'Value locked', values: tvl.values }]}
		height={HEIGHT}
		format={compact}
		loading={!economy && !failed}
		error={missing(economy?.tvl)}
		{onretry}
	>
		{#snippet footer()}<FooterFigures items={span(tvl)} />{/snippet}
	</ChartCard>
	<ChartCard
		title="Stablecoins"
		info="Stablecoins on Injective, all of them added up, counted by DefiLlama"
		value={economy?.stablecoins ? compact(economy.stablecoins.now) : '–'}
		change={stable.change}
		period={stable.period}
		times={stable.times}
		series={[{ id: 'stable', label: 'Stablecoins', values: stable.values }]}
		height={HEIGHT}
		format={compact}
		loading={!economy && !failed}
		error={missing(economy?.stablecoins)}
		{onretry}
	>
		{#snippet footer()}<FooterFigures items={span(stable)} />{/snippet}
	</ChartCard>
</div>
