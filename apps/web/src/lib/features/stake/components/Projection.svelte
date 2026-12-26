<script lang="ts">
	import Check from '$lib/components/Check.svelte'
	import Figure from '$lib/components/Figure.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TimeChart from '$lib/components/charts/TimeChart.svelte'
	import { Button } from '$lib/components/ui/button'
	import { typedAmount } from '$lib/amount-field'
	import { fmtDay } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtUsd, ungroup } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { project } from '../projection'

	// What staked INJ earns over 1, 3 or 5 years: the amount (your stake, 100, 1,000, 10,000 or any other), rewards left
	// aside or restaked monthly, what it earned at which rate and the total, both also in USD at today's INJ price, and a
	// chart of what it earned. The figures follow the pointer on the chart.
	// Your stake is projected at what it earns now, which is next to nothing where its validators pay nothing; any other
	// amount at `apr`, what INJ staked today gets.
	// Props: apr (fraction; undefined while loading), failed? (the APR couldn't be read: "–" instead of a skeleton), mine?
	// (your stake in INJ: the default amount and a preset), myApr? (what it earns, default `apr`), class?.
	interface Props {
		apr: number | undefined
		failed?: boolean
		mine?: number
		myApr?: number
		class?: string
	}
	let { apr, failed = false, mine, myApr, class: className = '' }: Props = $props()

	const RANGES = [
		{ value: '1', label: '1Y' },
		{ value: '3', label: '3Y' },
		{ value: '5', label: '5Y' },
	]
	const PRESETS = ['100', '1000', '10000']

	let range = $state('3')
	let compound = $state(false)
	/** What's typed or picked; none: the default (your stake, else 1,000) stands. */
	let typed = $state<string>()
	let at = $state<number>()

	const myAmount = $derived(mine && mine > 0 ? String(Number(mine.toFixed(mine < 1 ? 4 : 2))) : undefined)
	const isMine = $derived(typed === undefined && !!myAmount)
	const amount = $derived(typed ?? myAmount ?? '1000')
	const value = $derived(Number(ungroup(amount)) || 0)
	const rate = $derived(isMine ? (myApr ?? apr) : apr)
	const years = $derived(Number(range))
	const plan = $derived(project(value, rate ?? 0, years, compound))
	const price = $derived(tokens.prices[INJ_DENOM])

	// Hovered: the figures at that month; else at the end.
	const point = $derived(at !== undefined && at < plan.times.length ? at : plan.times.length - 1)
	const earned = $derived(plan.earned[point] ?? 0)
	const label = $derived(at !== undefined && at < plan.times.length ? `Earned by ${fmtDay(plan.times[at]!)}` : `Earned in ${years} year${years === 1 ? '' : 's'}`)

	const series = $derived([{ id: 'earned', label: 'Earned', color: 'var(--chart-1)', values: plan.earned }])
	const inj = (v: number) => `${fmtAmount(v, Math.abs(v) < 1 ? 3 : 2)} INJ`
	const usd = (v: number) => (price ? fmtUsd(v * price) : '–')
	const loading = $derived(rate === undefined && !failed)

	const choice = 'text-muted-foreground aria-pressed:bg-foreground/[0.06] aria-pressed:text-foreground tabular-nums'
</script>

{#snippet figure(name: string, amount: number)}
	<div class="min-w-0">
		<dt class="text-muted-foreground truncate text-xs leading-4 tabular-nums">{name}</dt>
		<dd class="truncate text-xl leading-7 tracking-[-0.015em] tabular-nums">
			{#if loading}<span class="skeleton inline-block h-5 w-28 align-middle"></span>{:else if rate === undefined}–{:else}<Figure value={inj(amount)} roll />{/if}
		</dd>
		<dd class="text-muted-foreground truncate text-xs leading-4 tabular-nums">
			{#if loading}<span class="skeleton inline-block h-3 w-14 align-middle"></span>{:else if rate !== undefined}{usd(amount)}{/if}
		</dd>
	</div>
{/snippet}

<Section title="Projected earnings" info="At today's rate, which changes with the network, and at today's INJ price. Not guaranteed." class={className}>
	{#snippet actions()}
		<SegmentedTabs bind:value={range} options={RANGES} label="Years" size="sm" />
	{/snippet}

	<div class="@container flex flex-col gap-3 px-3 pt-3">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<div class="flex flex-wrap items-center gap-1">
				<label class="field h-7 w-28 @min-[24rem]:w-36">
					<input
						inputmode="decimal"
						autocomplete="off"
						aria-label="Amount to stake"
						class="tabular-nums"
						value={amount}
						oninput={(e) => (typed = typedAmount(e, 6, amount))}
					/>
					<span class="text-muted-foreground text-xs">INJ</span>
				</label>
				{#if myAmount}<Button variant="ghost" size="xs" aria-pressed={isMine} class={choice} onclick={() => (typed = undefined)}>My stake</Button>{/if}
				{#each PRESETS as preset (preset)}
					<Button variant="ghost" size="xs" aria-pressed={!isMine && ungroup(amount) === preset} class={[choice, preset === '10000' && '@max-[24rem]:hidden']} onclick={() => (typed = preset)}>
						{Number(preset).toLocaleString('en-US')}
					</Button>
				{/each}
			</div>
			<Check bind:checked={compound} class="@min-[34rem]:ml-auto">Restake rewards monthly</Check>
		</div>

		<dl class="grid grid-cols-2 gap-3">
			{@render figure(`${label}${rate === undefined ? '' : ` at ${fmtPct(rate)}`}`, earned)}
			{@render figure('Total', value + earned)}
		</dl>
	</div>

	<div class="px-3 pt-1 pb-2">
		<TimeChart label="Projected earnings" times={plan.times} {series} height={170} format={inj} zero {loading} bind:at />
	</div>
</Section>
