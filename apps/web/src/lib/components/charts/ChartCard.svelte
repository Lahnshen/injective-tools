<script lang="ts">
	import type { Snippet } from 'svelte'
	import { fmtUsd } from '$lib/format'
	import Change from '../Change.svelte'
	import Figure from '../Figure.svelte'
	import LoadError from '../LoadError.svelte'
	import Section from '../Section.svelte'
	import SegmentedTabs from '../SegmentedTabs.svelte'
	import { seriesColor } from './colors'
	import { change as changeOf } from './scale'
	import TimeChart, { timeFormat, type Series } from './TimeChart.svelte'

	// A figure, its change and its chart, in a Section: the figure (20px) with its Change and a muted line saying over what
	// time, the ranges on the right of the title bar (and what each colour is, when there are several), the chart under
	// them. While a point is hovered the figure shows its value (the total of several series), the change up to it (not for
	// bars: each is an amount of its own), and the muted line its time, all in the same place.
	// Props: title, info?, value (the figure, as text), change? (a fraction), period? ("30 days"), ranges? ({ value, label
	// }[]), bind:range, times, series, kind?, height?, format?, axis?, time?, tone?, partial?, loading?, error? + onretry?
	// (a LoadError in the chart's place), actions? (snippet, in the title bar before the ranges), footer? (snippet under
	// the chart, after a hairline), class?. The chart's props are TimeChart's.
	interface Props {
		title: string
		info?: string
		value: string
		change?: number
		period?: string
		ranges?: { value: string; label: string }[]
		range?: string
		times: number[]
		series: Series[]
		kind?: 'area' | 'line' | 'bars'
		height?: number
		format?: (v: number) => string
		axis?: (v: number) => string
		time?: (ms: number) => string
		tone?: 'plain' | 'change' | 'sign'
		partial?: boolean
		loading?: boolean
		error?: string
		onretry?: () => void
		actions?: Snippet
		footer?: Snippet
		class?: string
	}
	let {
		title,
		info,
		value,
		change,
		period,
		ranges,
		range = $bindable(),
		times,
		series,
		kind,
		height = 180,
		format = fmtUsd,
		axis,
		time,
		tone,
		partial,
		loading = false,
		error,
		onretry,
		actions: actionsSnippet,
		footer,
		class: className = '',
	}: Props = $props()

	let at = $state<number>()
	const formatTime = $derived(time ?? timeFormat(times))

	/** The hovered point: its value (several series add up), the change from the first point to it, its time. */
	const hovered = $derived.by(() => {
		if (at === undefined || at >= times.length) return undefined
		const known = series.map((s) => s.values[at!]).filter((v): v is number => v !== null && v !== undefined)
		const sum = (i: number) => series.reduce<number | null>((t, s) => (s.values[i] == null ? t : (t ?? 0) + s.values[i]!), null)
		const totals = series.length === 1 ? series[0].values.slice(0, at + 1) : times.slice(0, at + 1).map((_, i) => sum(i))
		return {
			value: known.length ? format(known.reduce((a, b) => a + b, 0)) : '–',
			change: kind === 'bars' ? undefined : changeOf(totals),
			time: formatTime(times[at]) + (partial && at === times.length - 1 ? ', so far' : ''),
		}
	})
	const shownChange = $derived(hovered ? hovered.change : change)
</script>

<Section {title} {info} class={className}>
	{#snippet actions()}
		{#if series.length > 1}
			<ul class="text-muted-foreground flex shrink-0 items-center gap-3 text-xs" aria-label="Legend">
				{#each series as s, i (s.id)}
					<li class="flex items-center gap-1.5"><span class="size-2" style:background={s.color ?? seriesColor(i)}></span>{s.label}</li>
				{/each}
			</ul>
		{/if}
		{@render actionsSnippet?.()}
		{#if ranges?.length && range !== undefined}
			<SegmentedTabs bind:value={range} options={ranges} label="{title}: range" size="sm" />
		{/if}
	{/snippet}

	<div class="px-3 pt-2">
		<div class="flex h-7 min-w-0 items-baseline gap-2">
			<p class="truncate text-xl leading-7 font-medium tracking-[-0.015em] tabular-nums" title={hovered?.value ?? value}>
				{#if loading && !times.length && !hovered}<span class="skeleton inline-block h-5 w-24 rounded align-middle"></span>{:else}<Figure value={hovered?.value ?? value} />{/if}
			</p>
			{#if shownChange !== undefined || (change !== undefined && kind !== 'bars')}<Change value={shownChange} class="shrink-0 text-xs" />{/if}
		</div>
		<p class="text-muted-foreground h-4 truncate text-xs leading-4 tabular-nums">{hovered?.time ?? period ?? ''}</p>
	</div>
	<div class="p-3">
		{#if error && onretry}
			<div class="flex items-center justify-center" style:height="{height + 26}px">
				<LoadError what="this chart" {error} onretry={onretry} />
			</div>
		{:else}
			<TimeChart label={title} {times} {series} {kind} {height} {format} {axis} {time} {tone} {partial} {loading} bind:at />
		{/if}
	</div>
	{#if footer}
		<div class="border-t">{@render footer()}</div>
	{/if}
</Section>
