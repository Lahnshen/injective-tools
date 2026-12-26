<script lang="ts">
	import { ringLeft } from '../figures'

	// How old the quote is: a 14px ring that empties over the time to the next refresh. A click asks for a new quote at once;
	// it spins while one is being asked. Props: at (Date.now() when the quote came; undefined: no quote, an empty ring),
	// period (ms between refreshes), busy (a quote is being asked), disabled?, onrefresh.
	interface Props {
		at?: number
		period: number
		busy: boolean
		disabled?: boolean
		onrefresh: () => void
	}
	let { at, period, busy, disabled = false, onrefresh }: Props = $props()

	const TICK_MS = 250
	const R = 5.25
	const LENGTH = 2 * Math.PI * R

	let now = $state(Date.now())
	$effect(() => {
		if (at === undefined) return
		now = Date.now()
		const timer = setInterval(() => (now = Date.now()), TICK_MS)
		return () => clearInterval(timer)
	})
	const left = $derived(at === undefined ? 0 : ringLeft(at, now, period))
</script>

<button
	type="button"
	class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring flex size-6 items-center justify-center rounded-sm outline-none transition-colors duration-100 focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
	aria-label="Refresh quote"
	title="Refresh quote"
	{disabled}
	onclick={onrefresh}
>
	<svg class={['size-3.5 -rotate-90', busy && 'animate-spin']} viewBox="0 0 14 14" aria-hidden="true">
		<circle cx="7" cy="7" r={R} fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.5" />
		<!-- While asking, a quarter of the ring turns; otherwise what's left of the wait, shrinking linearly between ticks. -->
		<circle
			cx="7"
			cy="7"
			r={R}
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-dasharray={LENGTH}
			stroke-dashoffset={LENGTH * (1 - (busy ? 0.25 : left))}
			class={busy ? '' : 'transition-[stroke-dashoffset] duration-250 ease-linear'}
		/>
	</svg>
</button>
