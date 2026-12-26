<script lang="ts">
	// Seconds between blocks: now, and a day's average over the range.
	// Props: network (its answer), error + onretry, range, now (seconds, from the live blocks).
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import { dayStart, lastDays, type Range } from './ranges'
	import type { Network } from './types'
	import { seconds } from './words'

	interface Props {
		network: Network | undefined
		error: string
		onretry: () => void
		range: Range
		now: number | undefined
	}
	let { network, error, onretry, range, now }: Props = $props()

	const days = $derived(network ? lastDays(network.days, range) : [])
	const values = $derived(days.map((d) => (d.blocks > 0 ? 86_400 / d.blocks : null)))
	const latest = $derived(now ?? values.at(-1) ?? undefined)
	const failed = $derived(network ? undefined : error || undefined)
</script>

<ChartCard
	title="Block time"
	info="Seconds between blocks: a day’s 86,400 seconds over its blocks."
	value={latest === undefined ? '–' : seconds(latest)}
	period="Now"
	times={days.map((d) => dayStart(d.day))}
	series={[{ id: 'pace', label: 'Block time', values }]}
	kind="line"
	height={92}
	format={seconds}
	axis={(v) => `${v.toFixed(2)}s`}
	loading={!network && !failed}
	error={failed}
	{onretry}
/>
