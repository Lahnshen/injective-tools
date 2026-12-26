<script lang="ts" module>
	import { fmtDay, fmtDayTime } from '$lib/dates'

	/** One line, area or stack of bars: its values line up with the chart's times (null: nothing known then, a gap). */
	export type Series = { id: string; label: string; color?: string; values: (number | null)[] }

	/** How a time shows in a tooltip: its day for daily points and longer, with the hour for anything shorter. */
	export function timeFormat(times: number[]): (ms: number) => string {
		return stepOf(times) >= 86_400_000 ? (ms) => fmtDay(ms) : (ms) => fmtDayTime(ms)
	}

	/** Large values in short (1.2M), as an axis has room for. */
	const compact = (v: number) => Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v)

	const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
	const easeOut = (p: number) => 1 - (1 - p) ** 3
</script>

<script lang="ts">
	import { untrack } from 'svelte'
	import { fade } from 'svelte/transition'
	import { fmtPct, fmtUsd } from '$lib/format'
	import { cn } from '$lib/utils'
	import { seriesColor, toneColor } from './colors'
	import { areaPath, change, linePath, nearest, niceTicks, stepOf, thin, timeTicks, type Point } from './scale'

	// Values over time: an area (the default), lines, or bars (stacked when there are several series). It fills its
	// container's width and sets its own height, so nothing jumps while it loads. Pointer, touch and the arrow keys (once
	// focused) move a crosshair to the nearest time, with a tooltip of every series' value there. It draws in on first show,
	// moves over when the same series get new values, and fades to another range.
	// Props: label (accessible name), times (ms, oldest first), series ({ id, label, color?, values }[]), kind? ('area' |
	// 'line' | 'bars', default 'area'), height? (of the plot, default 180), format? (values in the tooltip, default fmtUsd),
	// axis? (values on the axis; default the same, compact and without its unit: "500", not "500 INJ"), time? (times in the tooltip; default the day, with the hour
	// below daily points), tone? ('plain'; 'change': one series, --long when it ended up, --short when down; 'sign': one series
	// of bars, --long above 0, --short below), zero? (the axis
	// starts at 0; always for bars), partial? (the last point is still running: paler, "so far"), loading? (nothing yet: a
	// skeleton; something: it stays, faded), axes? (default true; false: only the shape and the hover), bind:at? (the index
	// under the pointer, undefined otherwise), class?.
	interface Props {
		label: string
		times: number[]
		series: Series[]
		kind?: 'area' | 'line' | 'bars'
		height?: number
		format?: (v: number) => string
		axis?: (v: number) => string
		time?: (ms: number) => string
		tone?: 'plain' | 'change' | 'sign'
		zero?: boolean
		partial?: boolean
		loading?: boolean
		axes?: boolean
		at?: number
		class?: string
	}
	let {
		label,
		times,
		series,
		kind = 'area',
		height = 180,
		format,
		axis,
		time,
		tone = 'plain',
		zero = false,
		partial = false,
		loading = false,
		axes = true,
		at = $bindable(),
		class: className = '',
	}: Props = $props()

	const uid = $props.id()
	const TOP = 6 // room above the plot for the top value label
	const AXIS_H = 20 // the time labels under the plot

	const formatValue = $derived(format ?? fmtUsd)
	const formatAxis = $derived(axis ?? (format ? (v: number) => (Math.abs(v) >= 1000 ? compact(v) : format(v).replace(/ \p{L}+$/u, '')) : (v: number) => fmtUsd(v, { compact: true })))
	const formatTime = $derived(time ?? timeFormat(times))
	const bars = $derived(kind === 'bars')
	const stacked = $derived(bars && series.length > 1)

	const colors = $derived(series.map((s, i) => (tone === 'change' && i === 0 ? toneColor(change(s.values)) : (s.color ?? seriesColor(i)))))

	// --- Moving between data: the same series move over, anything else fades in as a new range. ---

	/** What's on screen, kept to tell a continuation from another range. */
	let before: { ids: string; times: number[]; values: (number | null)[][]; lo: number; hi: number } | undefined
	/** Bumped on another range: the plot is drawn again and fades in. 0 is the first show, which draws in. */
	let range = $state(0)
	/** It has drawn in: the animation goes, or a browser that lays the chart out anew would play it once more. */
	let drawn = $state(false)
	/** The old values on the new times while moving over, and how far along (1: arrived). */
	let from = $state.raw<{ values: (number | null)[][]; lo: number; hi: number }>()
	let progress = $state(1)
	let frame = 0

	/** The old values at the new times: linear between old points, held flat past their ends. */
	function resample(oldTimes: number[], old: (number | null)[], at: number[]): (number | null)[] {
		return at.map((t) => {
			const i = nearest(oldTimes, t)
			if (i < 0) return null
			const j = oldTimes[i] <= t ? i + 1 : i - 1
			const [a, b] = [old[i], old[j]]
			if (a === null || a === undefined) return null
			if (j < 0 || j >= oldTimes.length || b === null || b === undefined || oldTimes[j] === oldTimes[i]) return a
			return a + ((b - a) * (t - oldTimes[i])) / (oldTimes[j] - oldTimes[i])
		})
	}

	/** The values drawn: on their way from the old ones while moving over. */
	const values = $derived.by(() => {
		if (progress >= 1 || !from) return series.map((s) => s.values)
		const p = easeOut(progress)
		return series.map((s, k) => s.values.map((v, i) => (v === null || from!.values[k]?.[i] == null ? v : from!.values[k][i]! + (v - from!.values[k][i]!) * p)))
	})

	// --- Scales ---

	/** Per time, the top and bottom of each series' bar: positives stack up from 0, negatives down. */
	const stacks = $derived.by(() => {
		if (!bars) return []
		return times.map((_, i) => {
			let [up, down] = [0, 0]
			return values.map((v) => {
				const x = v[i] ?? 0
				const seg = x >= 0 ? [up, (up += x)] : [down, (down += x)]
				return seg as [number, number]
			})
		})
	})

	const yTicks = $derived.by(() => {
		let [lo, hi] = [Infinity, -Infinity]
		const take = (v: number | null | undefined) => {
			if (typeof v === 'number' && Number.isFinite(v)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)]
		}
		if (bars) for (const col of stacks) for (const [a, b] of col) (take(a), take(b))
		else for (const s of series) s.values.forEach(take)
		if (lo === Infinity) [lo, hi] = [0, 1]
		if (zero || bars) [lo, hi] = [Math.min(lo, 0), Math.max(hi, 0)]
		return niceTicks(lo, hi, Math.max(2, Math.min(4, Math.floor(height / 40) + 1)))
	})
	/** The value range shown: the ticks' ends, on its way from the old one while moving over. */
	const domain = $derived.by(() => {
		const [lo, hi] = [yTicks[0] ?? 0, yTicks.at(-1) ?? 1]
		if (progress >= 1 || !from) return { lo, hi }
		const p = easeOut(progress)
		return { lo: from.lo + (lo - from.lo) * p, hi: from.hi + (hi - from.hi) * p }
	})

	$effect.pre(() => {
		const next = { ids: series.map((s) => s.id).join('\n'), times, values: series.map((s) => s.values) }
		// Only new data starts a move: what the move itself changes (progress, the domain, the range) mustn't.
		untrack(() => moveTo(next))
	})
	$effect(() => () => cancelAnimationFrame(frame))

	function moveTo(data: { ids: string; times: number[]; values: (number | null)[][] }) {
		const old = before
		// The value range these are drawn on (the derived ticks already follow the new data).
		const next = { ...data, lo: yTicks[0] ?? 0, hi: yTicks.at(-1) ?? 1 }
		before = next
		cancelAnimationFrame(frame)
		if (!old || !old.times.length || !next.times.length) {
			progress = 1
			if (old?.times.length && !next.times.length) range++
			return
		}
		const [os, ns] = [stepOf(old.times), stepOf(next.times)]
		const [ospan, nspan] = [old.times.at(-1)! - old.times[0], next.times.at(-1)! - next.times[0]]
		const overlap = Math.min(old.times.at(-1)!, next.times.at(-1)!) - Math.max(old.times[0], next.times[0])
		const same = old.ids === next.ids && (!os || !ns || (ns / os > 0.5 && ns / os < 2)) && (!ospan || (Math.abs(nspan - ospan) / ospan < 0.5 && overlap >= 0))
		if (!same) {
			progress = 1
			range++
			return
		}
		if (reducedMotion()) return void (progress = 1)
		from = { values: old.values.map((v) => resample(old.times, v, next.times)), lo: old.lo, hi: old.hi }
		progress = 0
		const start = performance.now()
		const tick = (now: number) => {
			progress = Math.min(1, (now - start) / 250)
			if (progress < 1) frame = requestAnimationFrame(tick)
		}
		frame = requestAnimationFrame(tick)
	}

	let width = $state(0)
	/** The axis's labels are 11px tabular figures, about 6.2px each. */
	const gutter = $derived(axes ? Math.ceil(Math.max(0, ...yTicks.map((t) => formatAxis(t).length)) * 6.2) + 10 : 0)
	const plotW = $derived(Math.max(0, width - gutter))
	const svgH = $derived(TOP + height + (axes ? AXIS_H : 2))

	const y = (v: number) => TOP + height - ((v - domain.lo) / (domain.hi - domain.lo || 1)) * height
	const step = $derived(stepOf(times) || 1)
	/** Bars take equal slots; lines go from edge to edge (one point alone sits in the middle). */
	const [t0, t1] = $derived(bars ? [times[0] - step / 2, (times.at(-1) ?? 0) + step / 2] : [times[0], times.at(-1) ?? 0])
	const x = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * plotW : plotW / 2)
	const band = $derived(times.length ? plotW / times.length : 0)
	const baseY = $derived(y(Math.min(Math.max(0, domain.lo), domain.hi)))

	/** More points than pixels: draw the ones that keep the shape, picked on the first series (or the total). */
	const kept = $derived.by(() => {
		const all = times.map((_, i) => i)
		if (bars || times.length <= Math.max(3, plotW)) return all
		const guide = times.map((t, i) => ({ x: t, y: series.length === 1 ? series[0].values[i] : series.reduce<number | null>((sum, s) => (s.values[i] == null ? sum : (sum ?? 0) + s.values[i]!), null), i }))
		return thin(guide, Math.max(3, Math.floor(plotW))).map((p) => p.i)
	})

	const lines = $derived(
		bars
			? []
			: values.map((v) => {
					const points: Point[] = kept.map((i) => ({ x: x(times[i]), y: v[i] === null || v[i] === undefined ? null : y(v[i]!) }))
					return { line: linePath(points, true), area: kind === 'area' ? areaPath(points, baseY, true) : '', dots: times.length === 1 && v[0] != null ? [{ x: x(times[0]), y: y(v[0]!) }] : [] }
				}),
	)

	/** Square bars with 1–2px between them, at least 1px wide. `under`: those below 0, when they have their own colour. */
	const barPaths = $derived.by(() => {
		if (!bars) return []
		const gap = band >= 8 ? 2 : band >= 4 ? 1 : 0
		const w = Math.max(1, band - gap)
		return series.map((_, k) => {
			let [body, tail, under] = ['', '', '']
			stacks.forEach((col, i) => {
				const [a, b] = col[k]
				if (a === b) return
				const rect = `M${(i * band + gap / 2).toFixed(2)},${y(a).toFixed(2)}h${w.toFixed(2)}V${y(b).toFixed(2)}h${(-w).toFixed(2)}Z`
				if (partial && i === times.length - 1) tail += rect
				else if (tone === 'sign' && b < a) under += rect
				else body += rect
			})
			return { body, tail, under }
		})
	})

	const grid = $derived(yTicks.map((v) => ({ v, y: Math.round(y(v)) + 0.5, label: formatAxis(v) })))

	const timeLabels = $derived.by(() => {
		if (!axes || !times.length || plotW <= 0) return []
		const ticks = timeTicks(bars ? times[0] : t0, bars ? (times.at(-1) ?? 0) : t1, Math.max(2, Math.floor(plotW / 64)))
		const out: { x: number; label: string }[] = []
		let right = -Infinity
		for (const t of ticks) {
			const w = t.label.length * 6.2
			const left = Math.min(Math.max(0, x(t.t) - w / 2), width - w)
			if (left < right + 8) continue
			out.push({ x: left, label: t.label })
			right = left + w
		}
		return out
	})

	/** Where the last whole point ends, for a running last point drawn paler. */
	const partialX = $derived(partial && times.length > 1 && !bars ? x(times[times.length - 2]) : undefined)

	// --- Pointer, touch and keys ---

	let pointerY = $state<number>()
	function point(event: PointerEvent) {
		if (!times.length || plotW <= 0) return
		const box = (event.currentTarget as SVGElement).getBoundingClientRect()
		const px = Math.min(Math.max(0, event.clientX - box.left), plotW)
		at = bars ? Math.min(times.length - 1, Math.floor(px / band)) : nearest(times, t0 + (px / (plotW || 1)) * (t1 - t0))
		pointerY = event.clientY - box.top
	}
	function key(event: KeyboardEvent) {
		if (!times.length) return
		const last = times.length - 1
		const moves: Record<string, number> = { ArrowLeft: (at ?? last + 1) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: last }
		if (event.key === 'Escape') at = undefined
		else if (event.key in moves) at = Math.min(last, Math.max(0, moves[event.key]))
		else return
		pointerY = undefined
		event.preventDefault()
	}

	const hoverX = $derived(at === undefined || at >= times.length ? undefined : bars ? at * band + band / 2 : x(times[at]))
	const rows = $derived(at === undefined || at >= times.length ? [] : series.map((s, k) => ({ id: s.id, label: s.label, color: tone === 'sign' ? toneColor(s.values[at!] ?? undefined) : colors[k], value: s.values[at!] })))
	const total = $derived(rows.reduce((sum, r) => sum + (r.value ?? 0), 0))

	let tipW = $state(0)
	let tipH = $state(0)
	const tipLeft = $derived(hoverX === undefined ? 0 : hoverX + 16 + tipW <= width ? hoverX + 16 : Math.max(0, hoverX - 16 - tipW))
	const tipTop = $derived(Math.min(Math.max(0, (pointerY ?? TOP + tipH / 2) - tipH / 2), Math.max(0, svgH - tipH)))

	// --- Words for a screen reader ---

	const summary = $derived.by(() => {
		const latest = (stacked ? times.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0)) : (series[0]?.values ?? [])).findLast((v) => v !== null && v !== undefined)
		if (latest === undefined || latest === null) return label
		const c = change(stacked ? [] : (series[0]?.values ?? []))
		return `${label}: ${formatValue(latest)}${c === undefined ? '' : `, ${c < 0 ? 'down' : 'up'} ${fmtPct(Math.abs(c))}`}`
	})
	const reduced = reducedMotion()
</script>

<div class={cn('relative w-full min-w-0', className)} bind:clientWidth={width} style:height="{svgH}px">
	{#if !times.length}
		{#if loading}
			<span class="skeleton absolute inset-x-0 rounded" style:top="{TOP}px" style:height="{height}px" role="status" aria-label="Loading"></span>
		{:else}
			<p class="text-muted-foreground absolute inset-x-0 flex items-center justify-center text-xs" style:top="{TOP}px" style:height="{height}px">No data yet</p>
		{/if}
	{:else if width > 0}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions: the arrow keys move the crosshair from point to point. -->
		<svg
			{width}
			height={svgH}
			class={['focus-visible:ring-ring block touch-pan-y overflow-visible rounded-sm outline-none transition-opacity duration-150 select-none focus-visible:ring-2', loading && 'opacity-50']}
			role="img"
			aria-label={summary}
			tabindex="0"
			onpointermove={point}
			onpointerdown={point}
			onpointerleave={() => (at = undefined)}
			onkeydown={key}
			onblur={() => (at = undefined)}
		>
			<defs>
				{#each series as s, k (s.id)}
					<linearGradient id="{uid}-fill-{k}" x1="0" y1="0" x2="0" y2="1">
						<stop offset="0" style:stop-color={colors[k]} stop-opacity="0.12" />
						<stop offset="1" style:stop-color={colors[k]} stop-opacity="0" />
					</linearGradient>
				{/each}
				<clipPath id="{uid}-reveal"><rect class={range === 0 && !drawn ? 'reveal' : undefined} onanimationend={() => (drawn = true)} x="-4" y="-4" width={plotW + 8} height={svgH + 8} /></clipPath>
				{#if partialX !== undefined}
					<clipPath id="{uid}-done"><rect x="-4" y="-4" width={partialX + 4} height={svgH + 8} /></clipPath>
					<clipPath id="{uid}-running"><rect x={partialX} y="-4" width={plotW - partialX + 8} height={svgH + 8} /></clipPath>
				{/if}
			</defs>

			{#each grid as g (g.v)}
				<line x1="0" x2={plotW} y1={g.y} y2={g.y} stroke="var(--border)" stroke-width="1" shape-rendering="crispEdges" />
				{#if axes}
					<text x={plotW + 8} y={Math.min(Math.max(g.y, TOP), TOP + height)} dominant-baseline="middle" class="fill-muted-foreground text-[11px] tabular-nums">{g.label}</text>
				{/if}
			{/each}
			{#each timeLabels as t (t.label + t.x)}
				<text x={t.x} y={TOP + height + 16} class="fill-muted-foreground text-[11px] tabular-nums">{t.label}</text>
			{/each}

			{#key range}
				<g in:fade={{ duration: range === 0 || reduced ? 0 : 150 }}>
					{#if bars}
						<!-- crispEdges: on whole pixels, so every gap is as wide as the next and bars that touch show no seam. -->
						<g class={range === 0 && !drawn ? 'grow' : undefined} onanimationend={() => (drawn = true)} style:transform-origin="0 {baseY}px" shape-rendering="crispEdges">
							{#each barPaths as b, k (series[k].id)}
								<path d={b.body} style:fill={tone === 'sign' ? 'var(--long)' : colors[k]} />
								{#if b.under}<path d={b.under} style:fill="var(--short)" />{/if}
								{#if b.tail}<path d={b.tail} style:fill={colors[k]} opacity="0.45" />{/if}
							{/each}
						</g>
					{:else}
						<g clip-path="url(#{uid}-reveal)">
							{#each partialX === undefined ? ['all'] : ['done', 'running'] as part (part)}
								<g clip-path={part === 'all' ? undefined : `url(#${uid}-${part})`} opacity={part === 'running' ? 0.45 : undefined}>
									{#each lines as l, k (series[k].id)}
										{#if l.area}<path d={l.area} fill="url(#{uid}-fill-{k})" />{/if}
										<path d={l.line} fill="none" style:stroke={colors[k]} stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
										{#each l.dots as d, i (i)}<circle cx={d.x} cy={d.y} r="3" style:fill={colors[k]} />{/each}
									{/each}
								</g>
							{/each}
						</g>
					{/if}
				</g>
			{/key}

			{#if hoverX !== undefined}
				{#if bars}
					<rect x={at! * band} y={TOP} width={band} height={height} class="fill-foreground/[0.05]" pointer-events="none" />
				{:else}
					<line x1={hoverX} x2={hoverX} y1={TOP} y2={TOP + height} stroke="var(--muted-foreground)" stroke-opacity="0.6" stroke-width="1" pointer-events="none" />
					{#each rows as r (r.id)}
						{#if r.value !== null && r.value !== undefined}
							<circle cx={hoverX} cy={y(r.value)} r="3" style:fill={r.color} stroke="var(--card)" stroke-width="1.5" pointer-events="none" />
						{/if}
					{/each}
				{/if}
			{/if}
		</svg>

		{#if hoverX !== undefined}
			<div class="tooltip pointer-events-none absolute z-10 w-max" style:left="{tipLeft}px" style:top="{tipTop}px" bind:offsetWidth={tipW} bind:offsetHeight={tipH} aria-hidden="true">
				<p class="text-muted-foreground whitespace-nowrap">
					{formatTime(times[at!])}{#if partial && at === times.length - 1}, so far{/if}
				</p>
				<div class="mt-1 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-0.5">
					{#each rows as r (r.id)}
						<span class="size-2 rounded-[1px]" style:background={r.color}></span>
						<span class="truncate">{r.label}</span>
						<span class="text-right font-medium tabular-nums">{r.value === null || r.value === undefined ? '–' : formatValue(r.value)}</span>
					{/each}
					{#if stacked}
						<span></span>
						<span class="text-muted-foreground mt-0.5 border-t pt-0.5">Total</span>
						<span class="mt-0.5 border-t pt-0.5 text-right font-medium tabular-nums">{formatValue(total)}</span>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</div>

<style>
	/* First show: a line draws in from the left, bars grow from their base. The app's reduced-motion rule stills both. */
	.reveal {
		transform-box: view-box;
		transform-origin: 0 0;
		animation: reveal 300ms ease-out;
	}
	@keyframes reveal {
		from {
			transform: scaleX(0);
		}
	}
	.grow {
		transform-box: view-box;
		animation: grow 250ms ease-out;
	}
	@keyframes grow {
		from {
			transform: scaleY(0);
		}
	}
</style>
