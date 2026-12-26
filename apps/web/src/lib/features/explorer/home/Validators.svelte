<script lang="ts">
	// The 10 biggest validators by voting power, and how few of the largest could stop the chain together.
	// Props: validators (/api/stake/validators, undefined until there), error + onretry.
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Section from '$lib/components/Section.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPct } from '$lib/format'
	import type { Validator } from '../../stake/types'
	import { addressPath } from '../links'
	import { nakamoto } from './nakamoto'
	import { count } from './words'

	let { validators, error, onretry }: { validators: Validator[] | undefined; error: string; onretry: () => void } = $props()

	const ROWS = 10
	const active = $derived((validators ?? []).filter((v) => v.status === 'bonded' && !v.jailed).sort((a, b) => b.votingPowerShare - a.votingPowerShare))
	const largest = $derived(active[0]?.votingPowerShare || 1)
	const halt = $derived(nakamoto(active.map((v) => v.votingPowerShare)))
	/** Whole INJ: the chain's base units over 10^18, enough for a figure. */
	const inj = (base: string) => Number(BigInt(base) / 10n ** 18n)
</script>

<Section title="Validators">
	{#snippet actions()}
		{#if validators}<span class="text-muted-foreground text-xs tabular-nums">{active.length} validators</span>{/if}
		<Button href="/stake" variant="link" size="xs" class="-mr-2">Stake</Button>
	{/snippet}
	{#if validators}
		<table class="w-full table-fixed">
			<thead>
				<tr class="text-muted-foreground h-8 border-b text-xs">
					<th class="w-10 pl-3 text-left font-normal">#</th>
					<th class="text-left font-normal">Name</th>
					<th class="w-44 pl-3 text-right font-normal max-md:w-28 max-sm:pr-3">Voting power</th>
					<th class="w-24 pr-3 text-right font-normal max-sm:hidden">Commission</th>
				</tr>
			</thead>
			<tbody>
				{#each active.slice(0, ROWS) as v, i (v.operatorAddress)}
					<tr class="h-9 border-b">
						<td class="text-muted-foreground pl-3 tabular-nums">{i + 1}</td>
						<td class="truncate font-medium"><a href={addressPath(v.operatorAddress)} class="underline-offset-2 hover:underline" title={v.moniker}>{v.moniker}</a></td>
						<td class="pl-3 max-sm:pr-3">
							<div class="flex items-center justify-end gap-3">
								<!-- Against the largest: shares of a tenth or less would all be slivers. -->
								<Meter value={v.votingPowerShare / largest} label="{v.moniker}: voting power against the largest" size="sm" class="w-24 max-md:hidden" />
								<span class="w-12 text-right tabular-nums" title="{count(inj(v.votingPower))} INJ">{fmtPct(v.votingPowerShare, 1)}</span>
							</div>
						</td>
						<td class="text-muted-foreground pr-3 text-right tabular-nums max-sm:hidden">{fmtPct(v.commission, 0)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if halt}
			<p class="bg-band text-muted-foreground flex min-h-8 items-center px-3 py-1.5 text-xs leading-4">
				The largest {halt} hold a third of the voting power, enough to stop the chain
			</p>
		{/if}
	{:else if error}
		<LoadError what="the validators" {error} {onretry} class="h-[392px]" />
	{:else}
		<div aria-hidden="true">
			<div class="h-8 border-b"></div>
			{#each { length: ROWS }, i (i)}
				<div class="flex h-9 items-center gap-3 border-b px-3"><span class="skeleton h-3 w-4"></span><span class="skeleton h-3 w-32"></span><span class="ml-auto skeleton h-3 w-24"></span></div>
			{/each}
			<div class="bg-band h-8"></div>
		</div>
	{/if}
</Section>
