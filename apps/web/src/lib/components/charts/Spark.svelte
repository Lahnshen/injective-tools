<script lang="ts">
	import { cn } from '$lib/utils'
	import { toneColor } from './colors'
	import { areaPath, change, linePath } from './scale'

	// A small line in a table cell or a tile: no axes, no hover. Cheap enough for hundreds on a page: one path (two with
	// `area`), no observers (`fill` stretches a fixed drawing with a non-scaling stroke). All but flat for what hardly moved (a
	// stablecoin), rather than its last digit's noise from top to bottom; an empty box of the same size under two values.
	// Props: values ((number | null)[], oldest first; null is a gap), width? (default 72), height? (default 24), fill?
	// (stretch to the container's width), tone? ('change' default: --long when it ended up, --short when down | 'plain' |
	// 'muted'), area? (default false), label? (accessible name; without one it's decoration), class?.
	interface Props {
		values: (number | null)[]
		width?: number
		height?: number
		fill?: boolean
		tone?: 'change' | 'plain' | 'muted'
		area?: boolean
		label?: string
		class?: string
	}
	let { values, width = 72, height = 24, fill = false, tone = 'change', area = false, label, class: className = '' }: Props = $props()

	const uid = $props.id()
	const known = $derived(values.filter((v): v is number => v !== null && Number.isFinite(v)))
	const color = $derived(tone === 'muted' ? 'var(--muted-foreground)' : tone === 'plain' ? 'var(--chart-1)' : toneColor(change(values)))

	const shape = $derived.by(() => {
		if (known.length < 2) return undefined
		const [lo, hi] = [Math.min(...known), Math.max(...known)]
		// The height stands for half a percent at least. 1px in from the top and bottom, so the stroke isn't cut.
		const span = Math.max(hi - lo, Math.abs(hi) * 0.005)
		const y = (v: number) => (span ? height / 2 - ((v - (lo + hi) / 2) / span) * (height - 2) : height / 2)
		const step = values.length > 1 ? width / (values.length - 1) : 0
		const points = values.map((v, i) => ({ x: i * step, y: v === null || !Number.isFinite(v) ? null : y(v) }))
		return { line: linePath(points), area: area ? areaPath(points, height) : '' }
	})
</script>

<svg
	width={fill ? '100%' : width}
	{height}
	viewBox="0 0 {width} {height}"
	preserveAspectRatio="none"
	class={cn('block shrink-0 overflow-visible', fill && 'w-full', className)}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	{#if shape}
		{#if shape.area}
			<defs>
				<linearGradient id="{uid}-fill" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" style:stop-color={color} stop-opacity="0.12" />
					<stop offset="1" style:stop-color={color} stop-opacity="0" />
				</linearGradient>
			</defs>
			<path d={shape.area} fill="url(#{uid}-fill)" />
		{/if}
		<path d={shape.line} fill="none" style:stroke={color} stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
	{/if}
</svg>
