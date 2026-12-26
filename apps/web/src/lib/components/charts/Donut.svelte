<script lang="ts">
	import type { Snippet } from 'svelte'
	import { fmtPct, fmtUsd } from '$lib/format'
	import { cn } from '$lib/utils'
	import Figure from '../Figure.svelte'
	import { seriesColor } from './colors'
	import { share } from './scale'

	// What something is made of: a ring of parts with 2px between them and square ends. A part under 1% still shows as a
	// sliver. Hovering a part (here, or in a legend beside it bound to `active`) keeps it and fades the others; the middle
	// then shows that part. The parts sweep in on first show.
	// Props: parts ({ id, label, value, color? }[]; colours default to --chart-1…7, then a paler grey each), label
	// (accessible name), size? (px, default 148), width? (of the ring, default 14), bind:active? (the id hovered), format?
	// (values, default fmtUsd), children? (snippet in the middle; default the total, or the active part's label, value and
	// share), class?.
	interface Part {
		id: string
		label: string
		value: number
		color?: string
	}
	interface Props {
		parts: Part[]
		label: string
		size?: number
		width?: number
		active?: string
		format?: (v: number) => string
		children?: Snippet
		class?: string
	}
	let { parts, label, size = 148, width = 14, active = $bindable(), format = fmtUsd, children, class: className = '' }: Props = $props()

	const uid = $props.id()
	const r = $derived((size - width) / 2)
	const circumference = $derived(2 * Math.PI * r)
	const shares = $derived(share(parts.map((p) => p.value)))
	const total = $derived(parts.reduce((sum, p) => sum + (p.value > 0 ? p.value : 0), 0))

	/** Each part's stretch of the ring, as fractions of it (pathLength 1). */
	const arcs = $derived.by(() => {
		const shown = parts.map((p, i) => ({ ...p, share: shares[i], color: p.color ?? seriesColor(i) })).filter((p) => p.share > 0)
		const gap = shown.length > 1 ? 2 / circumference : 0
		// A sliver is at least 1.5px of colour past its gap; the others give up what that takes.
		const least = gap + 1.5 / circumference
		const widened = shown.map((p) => Math.max(p.share, least))
		const sum = widened.reduce((a, b) => a + b, 0)
		let start = 0
		return shown.map((p, i) => {
			const span = widened[i] / sum
			const arc = { ...p, start, length: Math.max(0, span - gap) }
			start += span
			return arc
		})
	})
	const current = $derived(arcs.find((a) => a.id === active))
</script>

<div class={cn('relative shrink-0', className)} style:width="{size}px" style:height="{size}px">
	<svg width={size} height={size} viewBox="0 0 {size} {size}" class="block -rotate-90" role="img" aria-label="{label}: {arcs.map((a) => `${a.label} ${fmtPct(a.share, 1)}`).join(', ')}">
		<defs>
			<mask id="{uid}-sweep" maskUnits="userSpaceOnUse">
				<circle class="sweep" cx={size / 2} cy={size / 2} {r} fill="none" stroke="white" stroke-width={width + 2} pathLength="1" />
			</mask>
		</defs>
		{#if !arcs.length}
			<circle cx={size / 2} cy={size / 2} {r} fill="none" stroke="var(--border)" stroke-width={width} />
		{/if}
		<g mask="url(#{uid}-sweep)">
			{#each arcs as a (a.id)}
				<circle
					cx={size / 2}
					cy={size / 2}
					{r}
					fill="none"
					style:stroke={a.color}
					stroke-width={width}
					pathLength="1"
					stroke-dasharray="{a.length} {1 - a.length}"
					stroke-dashoffset={-a.start}
					class={['transition-opacity duration-150 ease-out', active !== undefined && active !== a.id && 'opacity-35']}
					role="presentation"
					onpointerenter={() => (active = a.id)}
					onpointerleave={() => (active = undefined)}
				/>
			{/each}
		</g>
	</svg>
	<div class="pointer-events-none absolute flex flex-col items-center justify-center overflow-hidden text-center leading-4" style:inset="{width + 6}px">
		{#if children}
			{@render children()}
		{:else if current}
			<span class="text-muted-foreground w-full truncate text-xs">{current.label}</span>
			<span class="mt-0.5 w-full truncate text-[15px] leading-5 font-medium tabular-nums"><Figure value={format(current.value)} /></span>
			<span class="text-muted-foreground text-xs tabular-nums">{fmtPct(current.share, 1)}</span>
		{:else}
			<span class="w-full truncate text-[15px] leading-5 font-medium tabular-nums"><Figure value={format(total)} /></span>
		{/if}
	</div>
</div>

<style>
	/* First show: the ring sweeps round from the top. The app's reduced-motion rule stills it. */
	.sweep {
		stroke-dasharray: 1 1;
		animation: sweep 350ms ease-out;
	}
	@keyframes sweep {
		from {
			stroke-dashoffset: 1;
		}
	}
</style>
