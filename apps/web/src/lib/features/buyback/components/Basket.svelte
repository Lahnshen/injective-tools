<script lang="ts">
	import Donut from '$lib/components/charts/Donut.svelte'
	import { seriesColor } from '$lib/components/charts/colors'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtRaw, fmtShare, fmtUsd, toHuman } from '$lib/format'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import type { BuybackRound } from '../types'

	// What's in the round's basket: a ring of its five most valuable tokens and the rest as "Other", beside the table of
	// every token (the most valuable first, the rest behind "Show all"), its amount, worth and share. A row and its part of
	// the ring light up together. Without a round (loading), skeletons. Props: round (undefined while loading).
	let { round }: { round: BuybackRound | undefined } = $props()

	const ROWS = 5
	const RING = 5
	const basket = $derived(round ? [...round.basket].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1)) : [])
	const total = $derived(basket.reduce((sum, c) => sum + (c.usd ?? 0), 0))
	let showAll = $state(false)
	let active = $state<string>()

	/** The ring: the five most valuable, then the rest together, each with its colour (the rows carry the same). */
	const parts = $derived.by(() => {
		const top = basket.slice(0, RING).filter((c) => (c.usd ?? 0) > 0)
		const rest = basket.slice(top.length).reduce((sum, c) => sum + (c.usd ?? 0), 0)
		const out = top.map((c, i) => ({ id: c.denom, label: tokenOf(c.denom).symbol, value: c.usd ?? 0, color: seriesColor(i) }))
		if (rest > 0) out.push({ id: 'other', label: 'Other', value: rest, color: seriesColor(7) })
		return out
	})
	const colorOf = (denom: string) => parts.find((p) => p.id === denom)?.color ?? (parts.at(-1)?.id === 'other' ? parts.at(-1)!.color : undefined)
	const partOf = (denom: string) => (parts.some((p) => p.id === denom) ? denom : 'other')

	const th = 'h-8 px-3 text-xs font-normal first:pl-3 last:pr-3'
</script>

<Section title="What’s in the basket" count={round ? basket.length : undefined}>
	{#if !round}
		<div class="flex flex-col items-center gap-3 p-3 lg:flex-row" aria-busy="true" aria-label="Loading">
			<span class="skeleton size-[148px] shrink-0 rounded-full"></span>
			<div class="w-full">
				{#each { length: ROWS }, i (i)}
					<div class="flex h-9 items-center border-b last:border-0"><span class="skeleton h-4 w-full rounded"></span></div>
				{/each}
			</div>
		</div>
	{:else}
		<!-- The ring beside the table where the box is wide enough, above it where it isn't. -->
		<div class="@container">
			<div class="flex flex-col @min-[36rem]:flex-row">
				{#if parts.length}
					<div class="flex w-full shrink-0 items-center justify-center self-stretch border-b p-5 @min-[36rem]:w-auto @min-[36rem]:border-r @min-[36rem]:border-b-0">
						<Donut {parts} bind:active label="The basket by worth" />
					</div>
				{/if}
				<div class="min-w-0 flex-1">
					<table class="w-full text-[13px]">
						<thead class="text-muted-foreground">
							<tr class="border-b">
								<th class="{th} text-left">Token</th>
								<th class="{th} text-right">Amount</th>
								<th class="{th} text-right">Worth</th>
								<th class="{th} text-right max-sm:hidden">Share</th>
							</tr>
						</thead>
						<tbody>
							{#each showAll ? basket : basket.slice(0, ROWS) as coin (coin.denom)}
								{@const token = tokenOf(coin.denom)}
								{@const color = colorOf(coin.denom)}
								<tr
									class={['h-9 border-b transition-opacity duration-100 last:border-0', active && active !== partOf(coin.denom) && 'opacity-45']}
									onpointerenter={() => color && (active = partOf(coin.denom))}
									onpointerleave={() => (active = undefined)}
								>
									<td class="pl-3">
										<span class="flex min-w-0 items-center gap-2">
											<span class="size-2 shrink-0 rounded-[1px]" style:background={color ?? 'transparent'} aria-hidden="true"></span>
											<TokenIcon {token} />
											<span class="min-w-0 truncate font-medium" title={coin.denom}>{token.symbol}</span>
										</span>
									</td>
									<td class="px-3 text-right tabular-nums" title={toHuman(coin.amount, token.decimals)}>{fmtRaw(coin.amount, token.decimals)}</td>
									<td class="px-3 text-right tabular-nums" title={coin.usd === undefined ? 'No price' : undefined}>{fmtUsd(coin.usd)}</td>
									<td class="text-muted-foreground pr-3 pl-3 text-right tabular-nums max-sm:hidden">{coin.usd !== undefined && total > 0 ? fmtShare(coin.usd / total) : '–'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
					{#if basket.length > ROWS}
						<More label={showAll ? 'Show less' : `Show all ${basket.length}`} onclick={() => (showAll = !showAll)} />
					{/if}
				</div>
			</div>
		</div>
	{/if}
</Section>
