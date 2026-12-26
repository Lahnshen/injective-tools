<script lang="ts">
	import EllipsisIcon from '$lib/icons/more-fill.svelte'
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
	import Meter from '$lib/components/Meter.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import Section from '$lib/components/Section.svelte'
	import { Button, buttonVariants } from '$lib/components/ui/button'
	import { fmtRaw, fmtShare, fmtUsd, short, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { cn } from '$lib/utils'
	import { clockNow } from '../clock.svelte'
	import { fmtRewards, rewardRate, rewardsAt } from '../live'
	import { injNumber, isEarning, paysNothing } from '../math'
	import { fmtApr, stake, validatorOf } from '../state.svelte'
	import type { Delegation, Validator } from '../types'
	import ValidatorBadge from './ValidatorBadge.svelte'

	// Your delegations, only when there are some: the validator, your stake and its worth, its share of all you stake, its
	// rewards counting up, its APR, and what to do on hover: Stake more (Move, where it earns nothing), the rest in a menu.
	// Props: onstake(validator), onunstake(delegation), onmove(delegation).
	interface Props {
		onstake: (validator: Validator) => void
		onunstake: (delegation: Delegation) => void
		onmove: (delegation: Delegation) => void
	}
	let { onstake, onunstake, onmove }: Props = $props()

	const account = $derived(stake.account)
	const list = $derived(account?.delegations ?? [])
	const total = $derived(account ? injNumber(account.totalStaked) : 0)
	const price = $derived(tokens.prices[INJ_DENOM])
	const nameOf = (address: string) => validatorOf(address)?.moniker ?? short(address, 14, 6)

	/** A row's rewards now: the last read plus what its stake earned since. */
	function rewardsOf(d: Delegation) {
		const rate = rewardRate([{ amount: injNumber(d.amount), apr: validatorOf(d.validator)?.apr ?? 0 }])
		return rewardsAt({ value: injNumber(d.rewards), at: stake.accountAt }, rate, clockNow())
	}

	const menu = 'overlay w-40 p-1'
	const item = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'
</script>

{#if list.length}
	<Section title="Your validators" count={list.length} class="@container">
		<table class="w-full table-fixed text-left">
			<thead class="text-muted-foreground text-xs">
				<tr class="h-8 border-b">
					<th class="px-3 font-normal">Validator</th>
					<th class="w-36 px-3 text-right font-normal">Staked</th>
					<th class="w-32 px-3 font-normal @max-[54rem]:hidden">Share</th>
					<th class="w-36 px-3 text-right font-normal @max-[36rem]:hidden">Rewards</th>
					<th class="w-20 px-3 text-right font-normal @max-[44rem]:hidden">APR</th>
					<th class="w-36 pr-3 font-normal max-sm:w-10"><span class="sr-only">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each list as d (d.validator)}
					{@const v = validatorOf(d.validator)}
					{@const idle = !!v && paysNothing(v)}
					{@const share = total ? injNumber(d.amount) / total : 0}
					{@const live = rewardsOf(d)}
					<tr class="group hover:bg-foreground/[0.04] h-11 border-b last:border-b-0">
						<td class="px-3 py-1.5">
							<p class="flex min-w-0 items-center gap-1.5 leading-4">
								<span class="truncate font-medium" title={nameOf(d.validator)}>{nameOf(d.validator)}</span>
								{#if v}<ValidatorBadge validator={v} />{/if}
							</p>
							{#if idle}
								<p class="text-warning text-xs leading-4">{isEarning(v) ? 'Keeps all rewards' : 'Earns nothing'}</p>
							{:else}
								<p class="text-muted-foreground text-xs leading-4 tabular-nums @min-[44rem]:hidden">{fmtApr(v?.apr)} APR</p>
							{/if}
						</td>
						<td class="px-3 py-1.5 text-right tabular-nums">
							<span class="block leading-4">{fmtRaw(d.amount, 18, 2)} <span class="text-muted-foreground text-xs leading-none">INJ</span></span>
							<span class="text-muted-foreground block text-xs leading-4">{fmtUsd(usdValue(INJ_DENOM, d.amount))}</span>
						</td>
						<td class="px-3 @max-[54rem]:hidden">
							<span class="flex items-center gap-2 tabular-nums">
								<Meter value={share} label="Share of your stake" size="sm" tone="bg-foreground/45" class="w-14" />
								<span class="text-muted-foreground text-xs">{fmtShare(share)}</span>
							</span>
						</td>
						<td class="px-3 py-1.5 text-right tabular-nums @max-[36rem]:hidden" title="{toHuman(d.rewards, 18)} INJ at the last read">
							<span class="block leading-4"><Rolling value={fmtRewards(live)} /> <span class="text-muted-foreground text-xs leading-none">INJ</span></span>
							<span class="text-muted-foreground block text-xs leading-4">{price ? fmtUsd(live * price) : '–'}</span>
						</td>
						<td class="px-3 text-right tabular-nums @max-[44rem]:hidden">{fmtApr(v?.apr)}</td>
						<td class="pr-3">
							<div class="flex items-center justify-end gap-1">
								{#if idle}
									<Button variant="row" size="xs" class="max-sm:hidden" disabled={d.amount === 0n} aria-label="Move the stake with {nameOf(d.validator)}" onclick={() => onmove(d)}>Move</Button>
								{:else}
									<Button variant="row" size="xs" class="max-sm:hidden" disabled={!v} aria-label="Stake more with {nameOf(d.validator)}" onclick={() => v && onstake(v)}>Stake more</Button>
								{/if}
								<Menu>
									<MenuTrigger
										aria-label="More for {nameOf(d.validator)}"
										class={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'text-muted-foreground hover:text-foreground -mr-1.5')}
									>
										<EllipsisIcon class="size-3.5" aria-hidden="true" />
									</MenuTrigger>
									<MenuContent side="bottom" align="end" sideOffset={4} class={menu}>
										{#if !idle}<MenuItem class={cn(item, 'sm:hidden')} disabled={!v} onSelect={() => v && onstake(v)}>Stake more</MenuItem>{/if}
										<MenuItem class={cn(item, idle && 'sm:hidden')} disabled={d.amount === 0n} onSelect={() => onmove(d)}>Move</MenuItem>
										<MenuItem class={item} disabled={d.amount === 0n} onSelect={() => onunstake(d)}>Unstake</MenuItem>
									</MenuContent>
								</Menu>
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</Section>
{/if}
