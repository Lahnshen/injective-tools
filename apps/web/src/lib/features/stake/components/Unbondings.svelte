<script lang="ts">
	import Meter from '$lib/components/Meter.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fmtDay, fmtExactTime, fmtLeft } from '$lib/dates'
	import { fmtRaw, fmtUsd, short } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import { clockNow } from '../clock.svelte'
	import { progress } from '../projection'
	import { stake, validatorOf } from '../state.svelte'

	// INJ on its way back from unstaking, soonest first, only when there is some: from which validator, the amount, how far
	// along the wait is, and how long is left (the date and time on hover).
	const account = $derived(stake.account)
	const days = $derived(stake.overview?.unbondingDays ?? 21)
	const nameOf = (address: string) => validatorOf(address)?.moniker ?? short(address, 14, 6)
</script>

{#if account?.unbondings.length}
	<Section title="Unstaking" count={account.unbondings.length} info="This INJ earns nothing and arrives in your wallet by itself when the wait is over.">
		<table class="w-full table-fixed text-left">
			<thead class="text-muted-foreground text-xs">
				<tr class="h-8 border-b">
					<th class="px-3 font-normal">Validator</th>
					<th class="w-28 px-3 text-right font-normal sm:w-36">Amount</th>
					<th class="w-48 px-3 font-normal max-md:hidden">Progress</th>
					<th class="w-28 pr-3 text-right font-normal">Left</th>
				</tr>
			</thead>
			<tbody>
				{#each account.unbondings as u (u.validator + u.creationHeight)}
					{@const at = u.completesAt.getTime()}
					<tr class="h-11 border-b last:border-b-0">
						<td class="truncate px-3 font-medium" title={nameOf(u.validator)}>{nameOf(u.validator)}</td>
						<td class="px-3 py-1.5 text-right tabular-nums">
							<span class="block leading-4">{fmtRaw(u.amount, 18, 2)} <span class="text-muted-foreground text-xs leading-none">INJ</span></span>
							<span class="text-muted-foreground block text-xs leading-4">{fmtUsd(usdValue(INJ_DENOM, u.amount))}</span>
						</td>
						<td class="px-3 max-md:hidden">
							<Meter value={progress(at, days, clockNow())} label="How far along the {days} days are" size="sm" />
						</td>
						<td class="pr-3 text-right tabular-nums" title={fmtExactTime(u.completesAt)}>
							<span class="block leading-4">{fmtLeft(at - clockNow())} left</span>
							<span class="text-muted-foreground block text-xs leading-4">{fmtDay(u.completesAt)}</span>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</Section>
{/if}
