<script lang="ts">
	import type { Snippet } from 'svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPct, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { isDust, type Action, type LendAccount, type LendMarket, type LendPosition } from './lending'

	// What the account supplies and what it borrows: two boxes side by side (one across the page when it has no loans), a
	// row per asset with its amount over its worth, its APY, and what can be done with it.
	// Props: account, marketOf, supplyApy (snippet: a market's supply APY cell), onopen(action, denom).
	interface Props {
		account: LendAccount
		marketOf: (denom: string) => LendMarket | undefined
		supplyApy: Snippet<[LendMarket]>
		onopen: (action: Action, denom: string) => void
	}
	let { account, marketOf, supplyApy, onopen }: Props = $props()

	const deposits = $derived(account.deposits.filter((p) => !isDust(p)))
	const debts = $derived(account.debts)
</script>

{#snippet rows(list: LendPosition[], kind: 'deposit' | 'debt')}
	<table class="w-full text-[13px]">
		<thead class="text-muted-foreground">
			<tr class="border-b">
				<th class="h-8 px-3 text-left text-xs font-normal">Asset</th>
				<th class="h-8 px-3 text-right text-xs font-normal">Amount</th>
				<th class="h-8 px-3 text-right text-xs font-normal">APY</th>
				<th class="h-8 w-0 px-3"><span class="sr-only">Actions</span></th>
			</tr>
		</thead>
		<tbody>
			{#each list as p (p.denom)}
				{@const m = marketOf(p.denom)}
				{@const symbol = m?.symbol ?? tokenOf(p.denom).symbol}
				<tr class="group h-11 border-b last:border-0">
					<td class="px-3">
						<span class="flex items-center gap-2 font-medium"><TokenIcon token={{ ...tokenOf(p.denom), symbol }} class="size-6" />{symbol}</span>
					</td>
					<td class="px-3 py-1.5 text-right leading-4 tabular-nums">
						<span class="block" title={m ? `${toHuman(p.amount, m.decimals)} ${symbol}` : undefined}>{m ? fmtSmall(toHuman(p.amount, m.decimals)) : p.amount}</span>
						<span class="text-muted-foreground block text-xs">{fmtUsd(p.usd)}</span>
					</td>
					<td class="px-3 text-right tabular-nums">
						{#if !m}–{:else if kind === 'deposit'}{@render supplyApy(m)}{:else}{fmtPct(m.borrowApy)}{/if}
					</td>
					<td class="px-3 text-right whitespace-nowrap">
						{#if m}
							<span class="-mr-2 inline-flex gap-1">
								{#if kind === 'deposit'}
									<Button size="xs" variant="row" onclick={() => onopen('withdraw', m.denom)}>Withdraw</Button>
									{#if m.depositAllowed}<Button size="xs" variant="row" class="max-sm:hidden" onclick={() => onopen('supply', m.denom)}>Supply more</Button>{/if}
								{:else}
									<Button size="xs" variant="row" onclick={() => onopen('repay', m.denom)}>Repay</Button>
									{#if m.borrowAllowed}<Button size="xs" variant="row" class="max-sm:hidden" onclick={() => onopen('borrow', m.denom)}>Borrow more</Button>{/if}
								{/if}
							</span>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

<div class={['grid items-start gap-3', deposits.length && debts.length && 'xl:grid-cols-2']}>
	{#if deposits.length}
		<Section title="You supply" count={deposits.length}>{@render rows(deposits, 'deposit')}</Section>
	{/if}
	{#if debts.length}
		<Section title="You borrow" count={debts.length}>{@render rows(debts, 'debt')}</Section>
	{/if}
</div>
