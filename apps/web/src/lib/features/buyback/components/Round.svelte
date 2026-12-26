<script lang="ts">
	import type { Snippet } from 'svelte'
	import Figure from '$lib/components/Figure.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { fmtPct, fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { countdown, expectedReturn, fraction, phaseAt, progress, roundReturn } from '../math'
	import type { BuybackRound, HistoryRound } from '../types'

	// The current round in one box of cells. Time first and biggest: what's next and how long until it, counting down, with
	// a thin line for how far the window has gone (and the moments it ends in the title and the line under it). Then the
	// basket's worth today, the INJ committed against the round's cap, and what the round returns: expected while it runs,
	// what it made once settled. Without a round (loading), the same cells shimmer.
	// Props: round (undefined while loading), now (ms, ticking), history (the past rounds, for a settled round's return).
	let { round, now, history }: { round: BuybackRound | undefined; now: number; history: HistoryRound[] | undefined } = $props()

	const phase = $derived(round ? phaseAt(round, now) : undefined)
	const filled = $derived(round ? Math.min(1, fraction(BigInt(round.totalCommitted), BigInt(round.roundCap))) : 0)

	/** The clock cell: what it counts to, the countdown (or the moment), the window it runs through. */
	const clock = $derived.by(() => {
		if (!round || !phase) return undefined
		if (phase === 'upcoming')
			return { label: 'Commits open in', value: countdown(Date.parse(round.commitStart) - now), at: round.commitStart, sub: `Close ${fmtDayTime(round.commitEnd)}` }
		if (phase === 'open')
			return {
				label: 'Commits close in',
				value: countdown(Date.parse(round.commitEnd) - now),
				at: round.commitEnd,
				sub: `${fmtDayTime(round.commitEnd)}, auction ends ${fmtDayTime(round.auctionEnd)}`,
				done: progress(round.commitStart, round.commitEnd, now),
			}
		if (phase === 'closed')
			return {
				label: 'Auction ends in',
				value: countdown(Date.parse(round.auctionEnd) - now),
				at: round.auctionEnd,
				sub: `Commits closed ${fmtDayTime(round.commitEnd)}`,
				done: progress(round.commitEnd, round.auctionEnd, now),
			}
		return { label: 'Auction ended', value: fmtDayTime(round.auctionEnd), at: round.auctionEnd, sub: `Commits closed ${fmtDayTime(round.commitEnd)}` }
	})

	const settledReturn = $derived.by(() => {
		const r = round && history?.find((h) => h.contractRoundId === round.contractRoundId)
		return r ? roundReturn(r) : undefined
	})
	const returned = $derived(phase === 'settled' ? settledReturn : round ? expectedReturn(round) : undefined)
	const signedPct = (v: number | undefined) => (v === undefined ? '–' : `${v < 0 ? '−' : '+'}${fmtPct(Math.abs(v), 1)}`)
</script>

{#snippet cell(label: string, body: Snippet, info?: string, className = '')}
	<div class={['bg-card flex min-w-0 flex-col px-3 py-2.5', className]}>
		<p class="text-muted-foreground flex items-center gap-1 text-xs leading-4">{label}{#if info}<InfoTip text={info} label="About {label}" />{/if}</p>
		{@render body()}
	</div>
{/snippet}

{#snippet figure(value: string, title?: string, roll = false, className = '')}
	<p class={['mt-1 h-7 truncate text-xl leading-7 tracking-[-0.015em] tabular-nums', className]} title={title ?? value}><Figure {value} {roll} /></p>
{/snippet}

{#snippet skeleton()}
	<span class="mt-1 flex h-7 items-center"><span class="skeleton h-5 w-24"></span></span>
	<span class="mt-auto block pt-1.5"><span class="block h-4"></span></span>
{/snippet}

<!-- The hairlines between the cells are the box's own colour showing through 1px gaps. -->
<div class="@container">
	<div class="surface bg-border bg-clip-padding grid grid-cols-2 gap-px overflow-clip @min-[44rem]:grid-cols-[1.5fr_1fr_1fr_1fr]">
		{#if !round || !clock}
			{#snippet bigSkeleton()}
				<span class="mt-1 flex h-9 items-center"><span class="skeleton h-7 w-40"></span></span>
				<span class="mt-auto block pt-1.5"><span class="block h-4"></span></span>
			{/snippet}
			{@render cell('Commits close in', bigSkeleton, undefined, 'col-span-2 @min-[44rem]:col-span-1')}
			{#each ['Basket today', 'Committed', 'Expected return'] as label, i (label)}{@render cell(label, skeleton, undefined, i === 2 ? 'col-span-2 @min-[44rem]:col-span-1' : '')}{/each}
		{:else}
			{#snippet time()}
				<p class="mt-1 h-9 truncate text-[30px] leading-9 tracking-[-0.02em] tabular-nums" title={fmtExactTime(clock.at)}>{clock.value}</p>
				<div class="mt-auto pt-1.5">
					{#if clock.done !== undefined}<Meter value={clock.done} label="How far the window has gone" size="sm" class="mb-1.5" />{/if}
					<p class="text-muted-foreground truncate text-xs leading-4 tabular-nums" title={clock.sub}>{clock.sub}</p>
				</div>
			{/snippet}
			{#snippet basket()}
				{@render figure(round.basketUsd === null ? '–' : fmtUsd(round.basketUsd), undefined, true)}
				<p class="text-muted-foreground mt-auto pt-1.5 text-xs leading-4">{round.basket.length} tokens</p>
			{/snippet}
			{#snippet committed()}
				{@render figure(`${fmtRaw(round.totalCommitted, INJ_DECIMALS, 2)} INJ`, undefined, true)}
				<div class="mt-auto flex items-center gap-2 pt-1.5 text-xs leading-4">
					<Meter value={filled} label="INJ committed of the round cap" size="sm" class="min-w-8 flex-1" />
					<span class="text-muted-foreground shrink-0 tabular-nums">of {fmtRaw(round.roundCap, INJ_DECIMALS, 2)}</span>
				</div>
			{/snippet}
			{#snippet yieldBody()}
				{@render figure(signedPct(returned), undefined, false, returned === undefined ? '' : returned < 0 ? 'text-short' : 'text-long')}
				<p class="text-muted-foreground mt-auto pt-1.5 text-xs leading-4">{phase === 'settled' ? 'At the auction’s prices' : 'If prices hold'}</p>
			{/snippet}
			{@render cell(clock.label, time, undefined, 'col-span-2 @min-[44rem]:col-span-1')}
			{@render cell('Basket today', basket)}
			{@render cell('Committed', committed)}
			{@render cell(
				phase === 'settled' ? 'Returned' : 'Expected return',
				yieldBody,
				phase === 'settled'
					? 'The basket against the INJ burned, both at the auction’s prices.'
					: 'The basket’s worth today against the worth of the INJ committed so far. It falls as more INJ comes in, and moves with prices until the auction ends.',
				'col-span-2 @min-[44rem]:col-span-1',
			)}
		{/if}
	</div>
</div>
