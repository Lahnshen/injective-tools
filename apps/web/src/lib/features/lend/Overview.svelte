<script lang="ts">
	import BigStat from '$lib/components/BigStat.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtPct, fmtUsd } from '$lib/format'
	import { DANGER_HEALTH, healthGauge, healthTone, interest } from './overview'
	import type { LendAccount, LendMarket } from './lending'

	// An account's figures, one box of three cells: its net worth here, its health (a bar from safe to liquidation with its
	// borrow limit marked, and what it can still borrow), and the interest it earns minus what it pays.
	// Props: account (with a position), marketOf, supplyYield (a market's full supply APY; undefined while unknown).
	interface Props {
		account: LendAccount
		marketOf: (denom: string) => LendMarket | undefined
		supplyYield: (m: LendMarket) => number | undefined
	}
	let { account, marketOf, supplyYield }: Props = $props()

	const net = $derived(account.collateralUsd - account.debtUsd)
	const health = $derived(account.health ?? undefined)
	const tone = $derived(healthTone(health))
	const gauge = $derived(healthGauge(account))
	const earned = $derived(interest(account, marketOf, supplyYield))
	const BARS = { default: 'bg-foreground/80', long: 'bg-long', short: 'bg-short', warning: 'bg-warning' }
	/** "+$12.40", "−$3.10": what interest adds or takes. */
	const signed = (usd: number) => `${usd < 0 ? '−' : '+'}${fmtUsd(Math.abs(usd))}`
</script>

<!-- Two figures side by side at the foot of a cell. -->
{#snippet pair(items: [string, string, string?][])}
	<dl class="grid grid-cols-2 gap-3">
		{#each items as [what, value, className] (what)}
			<div class="min-w-0">
				<dt class="text-muted-foreground text-xs leading-4">{what}</dt>
				<dd class={['truncate leading-5 tabular-nums', className]} title={value}>{value}</dd>
			</div>
		{/each}
	</dl>
{/snippet}

<div class="@container">
	<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip @min-[40rem]:grid-cols-3">
		<BigStat label="Net worth here" info="What you supplied minus what you borrowed, at the prices the lending contract uses." value={fmtUsd(net)} tone={net < 0 ? 'short' : 'default'}>
			{@render pair([
				['Supplied', fmtUsd(account.collateralUsd)],
				['Borrowed', fmtUsd(account.debtUsd)],
			])}
		</BigStat>
		<BigStat
			label="Health"
			info="Your collateral’s liquidation value against your loans. At 1.00 your loans can be liquidated. The bar ends there; the line on it is your borrow limit."
			value={health === undefined ? 'No loans' : health > 100 ? '>100' : health.toFixed(2)}
			{tone}
		>
			{#snippet sub()}
				{#if health !== undefined && health < DANGER_HEALTH}<span class="text-short">Close to liquidation: repay or add collateral</span>{:else}You can borrow {fmtUsd(gauge.room)} more{/if}
			{/snippet}
			<Meter value={gauge.used} mark={gauge.limit} label="Share of the liquidation point your loans take" tone={BARS[tone]} size="lg" />
			<div class="text-muted-foreground mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs leading-4 tabular-nums">
				<span>{fmtUsd(account.debtUsd)} of {fmtUsd(account.borrowLimitUsd)} limit</span>
				<span>Liquidation {fmtUsd(account.liquidationThresholdUsd)}</span>
			</div>
		</BigStat>
		<BigStat
			label="Interest"
			info="What your deposits earn minus what your loans cost, at today’s rates. Rates move as people supply and borrow."
			value={earned && signed(earned.year)}
			tone={earned && earned.year < 0 ? 'short' : 'default'}
			sub="A year"
		>
			{#if earned}
				{@render pair([
					['A day', signed(earned.day), earned.day < 0 ? 'text-short' : ''],
					['On your net worth', fmtPct(earned.onNet), earned.onNet !== undefined && earned.onNet < 0 ? 'text-short' : ''],
				])}
			{:else}<span class="block h-9"></span>{/if}
		</BigStat>
	</div>
</div>
