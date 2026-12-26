<script lang="ts">
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import { fmtPrice } from '$lib/format'
	import { resource } from '$lib/resource.svelte'
	import type { Token } from '$lib/tokens/types'
	import { priceHistory } from './data'

	// A token's price over 7 days to a year (/api/tokens/history), its figure and change above it. Nothing when the token
	// has no history. Props: token, price? (now, for the figure before the pointer moves).
	let { token, price }: { token: Token; price?: number } = $props()

	const RANGES = [
		{ value: '7d', label: '7D' },
		{ value: '30d', label: '30D' },
		{ value: '90d', label: '90D' },
		{ value: '1y', label: '1Y' },
	]
	const PERIODS: Record<string, string> = { '7d': '7 days', '30d': '30 days', '90d': '90 days', '1y': 'a year' }
	let range = $state('30d')
	const history = resource(
		() => `explorer:price:${token.denom}:${range}`,
		(signal) => priceHistory(token.denom, range, signal),
	)
	const values = $derived(history.value?.prices[token.denom])
	const first = $derived(values?.find((v) => v !== null) ?? undefined)
	const last = $derived(price ?? values?.findLast((v) => v !== null) ?? undefined)
	const usd = (v: number) => `$${fmtPrice(v)}`
</script>

{#if !history.value || values}
	<ChartCard
		title="{token.symbol} price"
		value={last !== undefined ? usd(last) : '–'}
		change={first && last !== undefined ? last / first - 1 : undefined}
		period={PERIODS[range]}
		ranges={RANGES}
		bind:range
		times={history.value?.times ?? []}
		series={[{ id: token.denom, label: token.symbol, values: values ?? [] }]}
		format={usd}
		tone="change"
		loading={!history.value && !history.error}
		error={history.error && !history.value ? history.error : undefined}
		onretry={() => history.refresh()}
	/>
{/if}
