<script lang="ts">
	import type { Snippet } from 'svelte'
	import { slide } from 'svelte/transition'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { Button } from '$lib/components/ui/button'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { fmtPct, fmtPrice, fmtRaw, fmtUsd } from '$lib/format'
	import { ms } from '$lib/motion'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { FULLY_USED, usdOf, type Action, type LendMarket } from './lending'
	import RateChart from './RateChart.svelte'
	import { fits, type RateModel } from './rates'

	// The market's assets: their rates, size and utilisation, with Supply and Borrow. A row whose rate model can be read
	// (and gives today's rate) opens under itself, one at a time, to where its interest rate goes and its limits; the
	// others open the dialog, as the whole row does on a phone. Props: markets (undefined while loading), error, onretry,
	// models (rate models by denom; undefined while loading or unavailable), supplyApy (snippet: a market's supply APY),
	// ltvHint, extraYield (denoms whose supply APY includes staking or farm yield), totals? (snippet in the title bar),
	// onopen(action, denom).
	interface Props {
		markets: LendMarket[] | undefined
		error: string
		onretry: () => void
		models: Record<string, RateModel> | undefined
		supplyApy: Snippet<[LendMarket]>
		ltvHint: string
		extraYield: Set<string>
		totals?: Snippet
		onopen: (action: Action, denom: string) => void
	}
	let { markets, error, onretry, models, supplyApy, ltvHint, extraYield, totals, onopen }: Props = $props()

	/** Lent out this far, a pool is close to having nothing left to withdraw: its utilisation shows as a caution. */
	const CROWDED = 0.95
	const COLUMNS = 8

	let opened = $state<string>()
	const modelOf = (m: LendMarket) => {
		const model = models?.[m.denom]
		return model && fits(model, m) ? model : undefined
	}

	function press(m: LendMarket) {
		if (modelOf(m)) opened = opened === m.denom ? undefined : m.denom
		else onopen('supply', m.denom)
	}

	/** What stops supplying, borrowing or withdrawing this asset now, in a few words each. */
	function stops(m: LendMarket): string[] {
		const out: string[] = []
		if (!m.depositAllowed) out.push('Supplying is off')
		else if (BigInt(m.collateralCapacity) <= BigInt(m.totalSupplied)) out.push('The supply cap is reached')
		if (!m.borrowAllowed) out.push('Borrowing is off')
		else if (m.utilization >= m.loanCutoffRatio) out.push(`Borrowing stops past ${fmtPct(m.loanCutoffRatio, 0)} lent out`)
		if (!m.withdrawAllowed) out.push('Withdrawing is off')
		else if (m.utilization >= FULLY_USED) out.push('Withdrawals wait for borrowers to repay')
		return out
	}

	const th = 'h-8 px-3 max-xl:px-2 text-xs font-normal whitespace-nowrap first:pl-3 last:pr-3'
	const td = 'px-3 max-xl:px-2 whitespace-nowrap first:pl-3 last:pr-3'
</script>

{#snippet details(m: LendMarket, model: RateModel)}
	{@const capacity = BigInt(m.collateralCapacity) - BigInt(m.totalSupplied)}
	{@const stopped = stops(m)}
	<div class="grid gap-x-6 gap-y-3 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_17rem]">
		<div class="min-w-0">
			<p class="mb-2 flex items-center gap-1 font-medium">
				Where the interest rate goes
				<InfoTip
					label="About the interest rate"
					text="The contract sets {m.symbol}’s rates from how much of it is lent out: slowly up to {fmtPct(model.targetUtilization, 0)}, steeply after.{extraYield.has(m.denom)
						? ' Interest only: staking or farm yield comes on top of the supply rate.'
						: ''}"
				/>
			</p>
			<RateChart {model} utilization={m.utilization} symbol={m.symbol} />
		</div>
		<div class="flex min-w-0 flex-col gap-3">
			<dl class="rows">
				<div><dt>Price</dt><dd>{m.priceUsd ? `$${fmtPrice(m.priceUsd)}` : '–'}</dd></div>
				<div><dt>Liquidation at</dt><dd>{fmtPct(m.liquidationLtv, 0)} of collateral</dd></div>
				{#if m.depositAllowed}<div><dt>Minimum supply</dt><dd>{fmtRaw(m.minDeposit, m.decimals)} {m.symbol}</dd></div>{/if}
				{#if m.borrowAllowed}<div><dt>Minimum borrow</dt><dd>{fmtRaw(m.minBorrow, m.decimals)} {m.symbol}</dd></div>{/if}
				{#if m.depositAllowed}
					<div><dt>Capacity left</dt><dd title="{fmtRaw(m.collateralCapacity, m.decimals)} {m.symbol} in all">{fmtRaw(capacity > 0n ? capacity : 0n, m.decimals, 0)} {m.symbol}</dd></div>
				{/if}
				{#if m.borrowAllowed && m.utilization < m.loanCutoffRatio}<div><dt>Borrowing stops at</dt><dd>{fmtPct(m.loanCutoffRatio, 0)} lent out</dd></div>{/if}
				{#if stopped.length}
					<div>
						<dt>Now</dt>
						<dd class="text-warning text-right">{#each stopped as line (line)}<span class="block">{line}</span>{/each}</dd>
					</div>
				{/if}
			</dl>
			<!-- On a phone the row's buttons are hidden: they're here. -->
			<div class="flex gap-2 sm:hidden">
				<Button variant="outline" class="flex-1" disabled={!m.depositAllowed} onclick={() => onopen('supply', m.denom)}>Supply</Button>
				{#if m.borrowAllowed}<Button variant="outline" class="flex-1" onclick={() => onopen('borrow', m.denom)}>Borrow</Button>{/if}
			</div>
		</div>
	</div>
{/snippet}

<Section title="Markets" actions={totals}>
	{#if !markets && error}
		<LoadError what="the markets" {error} {onretry} />
	{:else if !markets}
		<div aria-busy="true" aria-label="Loading">
			<div class="bg-band h-8 border-b"></div>
			{#each { length: 7 }, i (i)}
				<div class="flex h-9 items-center border-b px-3 last:border-0"><span class="skeleton h-4 w-full rounded"></span></div>
			{/each}
		</div>
	{:else}
		<div class="relative overflow-x-auto">
			<table class="w-full text-[13px]">
				<thead class="text-muted-foreground">
					<tr class="border-b">
						<th class="{th} text-left">Asset</th>
						<th class="{th} text-right">
							<span class="inline-flex items-center gap-1"><InfoTip text="Includes hINJ and yINJ staking yield and fhINJ farm yield." label="About supply APY" />Supply APY</span>
						</th>
						<th class="{th} text-right max-sm:pr-3">Borrow APY</th>
						<th class="{th} text-right max-sm:hidden">Supplied</th>
						<th class="{th} text-right max-sm:hidden">Borrowed</th>
						<th class="{th} text-right max-md:hidden">Utilization</th>
						<th class="{th} text-right max-lg:hidden">
							<span class="inline-flex items-center gap-1"><InfoTip text={ltvHint} label="About max LTV" />Max LTV</span>
						</th>
						<th class="{th} w-0 max-sm:hidden"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				{#each markets as m (m.denom)}
					{@const model = modelOf(m)}
					{@const open = opened === m.denom && !!model}
					{@const crowded = m.utilization >= CROWDED}
					<tbody class="border-b last:border-0">
						<tr class={['group hover:bg-foreground/[0.04] h-9 cursor-pointer', open && 'bg-foreground/[0.03]']} onclick={() => press(m)}>
							<td class={td}>
								<button
									type="button"
									class="focus-visible:ring-ring flex items-center gap-2 rounded-sm font-medium outline-none focus-visible:ring-2"
									aria-expanded={model ? open : undefined}
									aria-label={model ? `${m.symbol}: interest rate and limits` : `${m.symbol}: supply or borrow`}
									onclick={(e) => (e.stopPropagation(), press(m))}
								>
									<!-- The market's symbol goes into the icon too: an asset missing from the token list (fhINJ) would otherwise
									     get a placeholder from its address. -->
									<TokenIcon token={{ ...tokenOf(m.denom), symbol: m.symbol }} class="size-6" />{m.symbol}
									{#if model}
										<ArrowDownIcon class={['text-muted-foreground size-3.5 transition-transform duration-150', open && 'rotate-180']} aria-hidden="true" />
									{/if}
								</button>
							</td>
							<td class="{td} text-long text-right text-[15px] tabular-nums">{@render supplyApy(m)}</td>
							<td class="{td} text-right tabular-nums max-sm:pr-3">{m.borrowAllowed ? fmtPct(m.borrowApy) : '–'}</td>
							<td class="{td} text-right tabular-nums max-sm:hidden" title="{fmtRaw(m.totalSupplied, m.decimals)} {m.symbol}">{fmtUsd(usdOf(m, BigInt(m.totalSupplied)), { compact: true })}</td>
							<td class="{td} text-right tabular-nums max-sm:hidden" title="{fmtRaw(m.totalBorrowed, m.decimals)} {m.symbol}">{fmtUsd(usdOf(m, BigInt(m.totalBorrowed)), { compact: true })}</td>
							<td class="{td} max-md:hidden">
								<span class={['flex items-center justify-end gap-2.5 tabular-nums', crowded && 'text-warning']}>
									{#if m.utilization >= FULLY_USED}
										<InfoTip text="{m.symbol} is fully lent out: withdrawals wait until borrowers repay. Only supply what you can leave in." label="About {m.symbol} utilization" />
									{/if}
									<Meter value={Math.min(1, m.utilization)} label="{m.symbol} utilization" tone={crowded ? 'bg-warning' : 'bg-foreground/45'} size="sm" class="w-16 max-xl:hidden" />
									<!-- The interest owed can take it a little past what was supplied. -->
									<span class="w-12 text-right">{fmtPct(Math.min(1, m.utilization), 1)}</span>
								</span>
							</td>
							<td class="{td} text-right tabular-nums max-lg:hidden">{fmtPct(m.borrowableLtv, 0)}</td>
							<td class="{td} text-right max-sm:hidden">
								<span class="-mr-2 inline-flex gap-1" role="presentation" onclick={(e) => e.stopPropagation()}>
									<Button size="xs" variant="row" class="w-14" disabled={!m.depositAllowed} onclick={() => onopen('supply', m.denom)}>Supply</Button>
									{#if m.borrowAllowed}
										<Button size="xs" variant="row" class="w-14" onclick={() => onopen('borrow', m.denom)}>Borrow</Button>
									{:else}
										<span class="inline-block w-14"></span>
									{/if}
								</span>
							</td>
						</tr>
						{#if open && model}
							<tr>
								<td colspan={COLUMNS} class="border-t p-0">
									<div transition:slide={{ duration: ms(150) }}>{@render details(m, model)}</div>
								</td>
							</tr>
						{/if}
					</tbody>
				{/each}
			</table>
		</div>
	{/if}
</Section>
