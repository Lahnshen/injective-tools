<script lang="ts">
	// The network over time: transactions a day over the range (today so far as the last, paler bar), and beside it the last
	// 48 hours.
	// Props: network (its answer), error + onretry, range.
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import { changeOf, dayStart, lastDays, period, weekChange, type Range } from './ranges'
	import type { Network } from './types'
	import { count } from './words'

	interface Props {
		network: Network | undefined
		error: string
		onretry: () => void
		range: Range
	}
	let { network, error, onretry, range }: Props = $props()

	const days = $derived(network ? lastDays(network.days, range) : [])
	const todayStart = $derived(network ? new Date(network.updatedAt).setUTCHours(0, 0, 0, 0) : 0)
	const txTimes = $derived(network ? [...days.map((d) => dayStart(d.day)), todayStart] : [])
	const txValues = $derived(network ? [...days.map((d) => d.txs), network.today.txs] : [])
	const txTotal = $derived(txValues.reduce((a, b) => a + b, 0))

	const hours = $derived(network?.hours ?? [])
	const sum = (items: { txs: number }[]) => items.reduce((a, b) => a + b.txs, 0)
	const last24 = $derived(sum(hours.slice(-24)))
	const before24 = $derived(sum(hours.slice(-48, -24)))

	// Errors show only while there's nothing to show: a failed refresh keeps the charts.
	const failed = $derived(network ? undefined : error || undefined)
	const loading = $derived(!network && !failed)
</script>

<div class="grid gap-3 lg:grid-cols-3 lg:[&>:first-child]:col-span-2">
	<ChartCard
		title="Transactions"
		info="The change is the last 7 days’ average against the first 7 days’ of the range."
		value={network ? count(txTotal) : '–'}
		change={weekChange(days.map((d) => d.txs))}
		period={network ? `${period(days.length)} and today so far` : ''}
		times={txTimes}
		series={[{ id: 'txs', label: 'Transactions', values: txValues }]}
		kind="bars"
		height={240}
		format={count}
		partial
		{loading}
		error={failed}
		{onretry}
	/>
	<ChartCard
		title="Last 48 hours"
		info="The change is the last 24 hours against the 24 before."
		value={network ? count(last24) : '–'}
		change={changeOf(last24, before24)}
		period="Last 24 hours"
		times={hours.map((h) => h.time)}
		series={[{ id: 'hours', label: 'Transactions', values: hours.map((h) => h.txs) }]}
		kind="bars"
		height={240}
		format={count}
		{loading}
		error={failed}
		{onretry}
	/>
</div>
