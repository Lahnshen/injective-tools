<script lang="ts">
	import { fmtPct } from '$lib/format'
	import { cn } from '$lib/utils'

	// A change in percent, green and ▲ when up, red and ▼ when down, muted when flat or unknown.
	// Props: value (a fraction: 0.0123 shows "▲ 1.23%"; undefined shows "–"), digits? (default 2), tinted? (on a tint, beside a
	// big figure), class?.
	interface Props {
		value: number | undefined
		digits?: number
		tinted?: boolean
		class?: string
	}
	let { value, digits = 2, tinted = false, class: className = '' }: Props = $props()

	// Rounds first, so a change that shows as 0.00% isn't colored.
	const shown = $derived(value === undefined || !Number.isFinite(value) ? undefined : Number(value.toFixed(digits + 2)))
	const tone = $derived(shown === undefined || shown === 0 ? 'flat' : shown > 0 ? 'up' : 'down')

	const text = { flat: 'text-muted-foreground', up: 'text-long', down: 'text-short' }
	const tint = { flat: 'bg-foreground/[0.06]', up: 'bg-long/12', down: 'bg-short/12' }
</script>

<!-- self-baseline: the number, not the arrow, stands on the line of the text beside it. The arrow is drawn: a font's own sits
     elsewhere on every system. -->
<span class={cn('inline-flex items-center gap-[0.25em] tabular-nums', text[tone], tinted && ['rounded-sm px-1.5 text-[11px] leading-[18px] font-medium', tint[tone]], className)}>
	{#if tone !== 'flat'}<svg viewBox="0 0 8 6" class={['h-[0.5em] w-[0.62em] shrink-0 fill-current', tone === 'down' && 'rotate-180']} aria-hidden="true"><path d="M4 0 8 6H0Z" /></svg>{/if}
	<span class="self-baseline">{shown === undefined ? '–' : fmtPct(Math.abs(shown), digits)}</span>
	{#if tone === 'down'}<span class="sr-only">down</span>{/if}
</span>
