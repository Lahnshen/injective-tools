<script lang="ts">
	import { fmtPct } from '$lib/format'
	import { linePath, niceTicks } from '$lib/components/charts/scale'
	import { apy, borrowRate, supplyRate, type RateModel } from './rates'

	// Where an asset's interest rates go as more of it is lent out: the borrow and supply APY against utilisation from 0 to
	// 100 %, with a line and dots where it is now. The pointer (or the arrow keys, once focused) reads the rates at any
	// utilisation. Drawn like the chart kit's charts (hairline grid, values on the right, 1.5px lines), and drawn in once.
	// Props: model, utilization (now), symbol.
	let { model, utilization, symbol }: { model: RateModel; utilization: number; symbol: string } = $props()

	const HEIGHT = 140
	const TOP = 6
	const AXIS_H = 20
	const STEPS = 100
	const SERIES = [
		{ id: 'borrow', label: 'Borrow', color: 'var(--chart-1)', rate: borrowRate },
		{ id: 'supply', label: 'Supply', color: 'var(--chart-2)', rate: supplyRate },
	] as const

	const now = $derived(Math.min(1, Math.max(0, utilization)))
	const curves = $derived(SERIES.map((s) => Array.from({ length: STEPS + 1 }, (_, i) => apy(s.rate(model, i / STEPS)))))
	const ticks = $derived(niceTicks(0, Math.max(...curves[0]), 4))
	const top = $derived(ticks.at(-1) || 1)
	const axisLabel = (v: number) => fmtPct(v, v !== 0 && v < 0.1 ? 1 : 0)

	let width = $state(0)
	const gutter = $derived(Math.ceil(Math.max(...ticks.map((t) => axisLabel(t).length)) * 6.2) + 10)
	const plotW = $derived(Math.max(0, width - gutter))
	const x = (u: number) => u * plotW
	const y = (v: number) => TOP + HEIGHT - (v / top) * HEIGHT
	const paths = $derived(curves.map((c) => linePath(c.map((v, i) => ({ x: x(i / STEPS), y: y(v) })))))

	/** The utilisation read: under the pointer, or now. */
	let at = $state<number>()
	const shown = $derived(at ?? now)
	const values = $derived(SERIES.map((s) => apy(s.rate(model, shown))))

	function point(event: PointerEvent) {
		const box = (event.currentTarget as SVGElement).getBoundingClientRect()
		at = Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / (plotW || 1))) * STEPS) / STEPS
	}
	function key(event: KeyboardEvent) {
		const moves: Record<string, number> = { ArrowLeft: -0.01, ArrowRight: 0.01, PageDown: -0.1, PageUp: 0.1 }
		if (event.key === 'Escape') at = undefined
		else if (event.key in moves) at = Math.round(Math.min(1, Math.max(0, (at ?? now) + moves[event.key])) * STEPS) / STEPS
		else return
		event.preventDefault()
	}
</script>

<div class="min-w-0">
	<!-- What the chart reads: now, or where the pointer is. -->
	<div class="flex h-5 items-center gap-4 text-xs tabular-nums">
		<span class="text-muted-foreground w-24">{at === undefined ? 'Now' : 'At'} {fmtPct(shown, 0)} used</span>
		{#each SERIES as s, i (s.id)}
			<span class="flex items-center gap-1.5">
				<span class="size-2 rounded-[1px]" style:background={s.color}></span>
				<span class="text-muted-foreground">{s.label}</span>
				<span>{fmtPct(values[i])}</span>
			</span>
		{/each}
	</div>
	<div class="relative mt-2 w-full" bind:clientWidth={width} style:height="{TOP + HEIGHT + AXIS_H}px">
		{#if width > 0}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions: the arrow keys move along the curve. -->
			<svg
				{width}
				height={TOP + HEIGHT + AXIS_H}
				class="focus-visible:ring-ring block touch-pan-y overflow-visible rounded-sm outline-none select-none focus-visible:ring-2"
				role="img"
				aria-label="{symbol} interest by utilisation: borrow {fmtPct(values[0])}, supply {fmtPct(values[1])} at {fmtPct(shown, 0)}"
				tabindex="0"
				onpointermove={point}
				onpointerdown={point}
				onpointerleave={() => (at = undefined)}
				onkeydown={key}
				onblur={() => (at = undefined)}
			>
				{#each ticks as t (t)}
					{@const ty = Math.round(y(t)) + 0.5}
					<line x1="0" x2={plotW} y1={ty} y2={ty} stroke="var(--border)" shape-rendering="crispEdges" />
					<text x={plotW + 8} y={ty} dominant-baseline="middle" class="fill-muted-foreground text-[11px] tabular-nums">{axisLabel(t)}</text>
				{/each}
				{#each [0, 0.25, 0.5, 0.75, 1] as u (u)}
					<text x={x(u)} y={TOP + HEIGHT + 16} text-anchor={u === 0 ? 'start' : u === 1 ? 'end' : 'middle'} class="fill-muted-foreground text-[11px] tabular-nums">{fmtPct(u, 0)}</text>
				{/each}

				<g class="reveal">
					{#each SERIES as s, i (s.id)}
						<path d={paths[i]} fill="none" style:stroke={s.color} stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
					{/each}
				</g>

				<!-- Now, and the pointer when it's elsewhere. -->
				<line x1={x(now)} x2={x(now)} y1={TOP} y2={TOP + HEIGHT} stroke="var(--muted-foreground)" stroke-opacity="0.6" stroke-dasharray="2 2" />
				{#if at !== undefined}
					<line x1={x(at)} x2={x(at)} y1={TOP} y2={TOP + HEIGHT} stroke="var(--muted-foreground)" stroke-opacity="0.6" />
				{/if}
				{#each SERIES as s, i (s.id)}
					<circle cx={x(shown)} cy={y(values[i])} r="3" style:fill={s.color} stroke="var(--card)" stroke-width="1.5" />
				{/each}
			</svg>
		{/if}
	</div>
</div>

<style>
	/* First show: the lines draw in from the left. The app's reduced-motion rule stills it. */
	.reveal {
		animation: reveal 300ms ease-out;
	}
	@keyframes reveal {
		from {
			clip-path: inset(0 100% 0 0);
		}
		to {
			clip-path: inset(0 0 0 0);
		}
	}
</style>
