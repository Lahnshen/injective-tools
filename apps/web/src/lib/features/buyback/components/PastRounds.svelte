<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import Change from '$lib/components/Change.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import HistoryIcon from '$lib/icons/history-line.svelte'
	import { fmtDay } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { injNumber, roundReturn, sumUsd } from '../math'
	import type { AccountRound, BuybackRound, HistoryRound } from '../types'

	// The finished rounds. Two charts, a bar a round: the INJ each one burned (its figure the total of the rounds shown, and
	// under it what every burn auction has burned) and what each returned (basket ÷ bid − 1; its figure the average). A
	// hovered bar puts its round and date under the figure. Then the table: INJ burned, the basket at the auction, the
	// return, and what this address committed and got, when it took part in any.
	// Props: history (undefined while loading), error, mine (the account's rounds; undefined without them), burned (the
	// round's all-time figure, when known), onretry.
	interface Props {
		history: HistoryRound[] | undefined
		error: string
		mine: AccountRound[] | undefined
		burned: BuybackRound['totalBurnedAllTime'] | undefined
		onretry: () => void
	}
	let { history, error, mine, burned, onretry }: Props = $props()

	const ROWS = 6
	let showAll = $state(false)
	const shown = $derived(history && !showAll ? history.slice(0, ROWS) : (history ?? []))

	// The charts run oldest to newest.
	const rounds = $derived([...(history ?? [])].reverse())
	const times = $derived(rounds.map((r) => Date.parse(r.endTime)))
	const roundAt = $derived(new Map(rounds.map((r, i) => [times[i], r])))
	const burnedInj = $derived(rounds.map((r) => injNumber(r.winningBid)))
	const returns = $derived(rounds.map((r) => roundReturn(r) ?? null))
	const known = $derived(returns.filter((v): v is number => v !== null))
	const average = $derived(known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined)
	/** "Round 16, Dec 23": the hovered bar, under the figure. */
	const label = (ms: number) => {
		const r = roundAt.get(ms)
		return r ? `Round ${r.contractRoundId ?? `#${r.chainRound}`}, ${fmtDay(ms)}` : fmtDay(ms)
	}
	const inj = (v: number) => `${fmtAmount(v, 0)} INJ`
	const injAxis = (v: number) => Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
	const signedPct = (v: number) => `${v < 0 ? '−' : '+'}${fmtPct(Math.abs(v), 1)}`

	const byRound = $derived(new Map((mine ?? []).map((r) => [r.contractRoundId, r])))
	/** The account took part in one of the rounds shown: only then the "you" column. */
	const took = $derived(!!history?.some((r) => r.contractRoundId !== null && byRound.has(r.contractRoundId)))

	const th = 'h-8 px-3 text-xs font-normal whitespace-nowrap first:pl-3 last:pr-3'
	const td = 'px-3 whitespace-nowrap first:pl-3 last:pr-3'
</script>

{#snippet allTime()}
	{#if burned}
		<p class="text-muted-foreground px-3 py-2 text-xs leading-4 tabular-nums">
			{fmtRaw(burned.amount, INJ_DECIMALS, 0)} INJ burned by every burn auction so far{burned.usd !== null ? `, ${fmtUsd(burned.usd, { compact: true })} when burned` : ''}
		</p>
	{/if}
{/snippet}

{#snippet spread()}
	<p class="text-muted-foreground px-3 py-2 text-xs leading-4 tabular-nums">Between {signedPct(Math.min(...known))} and {signedPct(Math.max(...known))} a round</p>
{/snippet}

<!-- When the rounds can't be read, the table says so once, for the charts too. -->
{#if history || !error}
	<div class="grid gap-3 md:grid-cols-2">
		<ChartCard
			title="INJ burned"
			value={history ? inj(burnedInj.reduce((a, b) => a + b, 0)) : ''}
			period={history ? `In the last ${rounds.length} rounds` : undefined}
			{times}
			series={[{ id: 'burned', label: 'Burned', values: burnedInj }]}
			kind="bars"
			height={150}
			format={inj}
			axis={injAxis}
			time={label}
			loading={!history}
			footer={burned ? allTime : undefined}
		/>
		<ChartCard
			title="Return"
			info="Each round’s basket against the INJ it burned, both at the auction’s prices. Tokens in the basket that can’t be sold at those prices would make it lower."
			value={average === undefined ? '–' : signedPct(average)}
			period={history ? `Average of ${known.length} rounds` : undefined}
			{times}
			series={[{ id: 'return', label: 'Return', values: returns }]}
			kind="bars"
			tone="sign"
			height={150}
			format={signedPct}
			axis={(v) => fmtPct(v, 0)}
			time={label}
			loading={!history}
			footer={burned && known.length ? spread : undefined}
		/>
	</div>
{/if}

<Section title="Past rounds">
	{#if !history && error}
		<LoadError what="the past rounds" {error} {onretry} />
	{:else if !history}
		<div aria-busy="true" aria-label="Loading">
			<div class="bg-band h-8 border-b"></div>
			{#each { length: ROWS }, i (i)}
				<div class="flex h-9 items-center border-b px-3 last:border-0"><span class="skeleton h-4 w-full rounded"></span></div>
			{/each}
		</div>
	{:else if !history.length}
		<EmptyState icon={HistoryIcon} title="No past rounds" />
	{:else}
		<div class="relative overflow-x-auto">
			<table class="w-full text-[13px]">
				<thead class="text-muted-foreground">
					<tr class="border-b">
						<th class="{th} text-left">Round</th>
						<th class="{th} text-left max-sm:hidden">Ended</th>
						<th class="{th} text-right max-sm:hidden">INJ burned</th>
						<th class="{th} text-right">Basket at auction</th>
						<th class="{th} text-right">Return</th>
						{#if took}
							<th class="{th} text-right max-md:hidden">
								<span class="inline-flex items-center gap-1"><InfoTip label="About your part" text="What you committed, and what you got at the auction's prices; rewards not claimed yet at today's." />You</span>
							</th>
						{/if}
					</tr>
				</thead>
				<tbody>
					{#each shown as r (r.chainRound)}
						{@const you = r.contractRoundId !== null ? byRound.get(r.contractRoundId) : undefined}
						<tr class="h-9 border-b last:border-0">
							<td class="{td} py-1.5 leading-4">
								<span class="font-medium" title="Burn auction #{r.chainRound}">{r.contractRoundId ?? `#${r.chainRound}`}</span>
								<span class="text-muted-foreground block text-xs sm:hidden">{fmtDay(r.endTime)}</span>
							</td>
							<td class="{td} text-muted-foreground max-sm:hidden">{fmtDay(r.endTime)}</td>
							<td class="{td} text-right tabular-nums max-sm:hidden">{fmtRaw(r.winningBid, INJ_DECIMALS, 2)}</td>
							<td class="{td} text-right tabular-nums">{r.basketUsd === null ? '–' : fmtUsd(r.basketUsd)}</td>
							<td class="{td} text-right"><Change value={roundReturn(r)} digits={1} /></td>
							{#if took}
								<td class="{td} text-right tabular-nums max-md:hidden">
									{#if you?.refunded}
										<span class="text-muted-foreground" title="The contract sent this commit back: this address was excluded from the round">Refunded</span>
									{:else if you}
										<span class="inline-flex items-center justify-end gap-1.5">
											{#if you.claimable}<Badge tone="success">To claim</Badge>{/if}
											<span>{fmtRaw(you.deposited, INJ_DECIMALS)} INJ</span>
											{#if you.earned.length}
												<span class="text-muted-foreground">→</span>
												<span>{fmtUsd(sumUsd(you.earned))}</span>
											{/if}
										</span>
									{/if}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if history.length > ROWS}
			<More label={showAll ? 'Show less' : `Show all ${history.length}`} onclick={() => (showAll = !showAll)} />
		{/if}
	{/if}
</Section>
