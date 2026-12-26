<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtAmount, fmtPct, short } from '$lib/format'
	import { accountUrl } from '$lib/injective/config'
	import type { MemeHolder } from './types'

	// A coin's biggest holders, for the Holders tab: rank, address (to the app's explorer), what it is (its creator, the
	// curve, the pool), and its share of the supply with a thin bar. Skeleton rows while they load; a line with Retry when
	// they don't.
	// Props: holders (undefined while loading), missing? (the fraction of the supply nobody has been found for yet), error?,
	// onretry.
	let { holders, missing = 0, error = '', onretry }: { holders: MemeHolder[] | undefined; missing?: number; error?: string; onretry: () => void } = $props()

	const TAG = { creator: 'Creator', curve: 'Curve', pool: 'Pool' } as const
	const th = 'h-8 px-3 text-xs font-normal'
	/** The bars are drawn against the biggest share, so the small ones are still told apart. */
	const top = $derived(Math.max(...(holders ?? []).map((h) => h.share), 0))
</script>

{#if error && !holders}
	<LoadError what="the holders" {error} {onretry} />
{:else if holders && !holders.length}
	<EmptyState title="No holders yet" />
{:else}
	<table class="w-full text-[13px]">
		<thead class="text-muted-foreground bg-band">
			<tr class="border-b">
				<th class={[th, 'w-10 text-right']}>#</th>
				<th class={[th, 'text-left']}>Address</th>
				<th class={[th, 'text-right max-sm:hidden']}>Amount</th>
				<th class={[th, 'w-40 text-right max-sm:w-24']}>Share</th>
			</tr>
		</thead>
		<tbody class="steady">
			{#if holders}
				{#each holders as h, i (h.address)}
					<tr class="h-9 border-b last:border-0">
						<td class="text-muted-foreground px-3 text-right tabular-nums">{i + 1}</td>
						<td class="px-3">
							<span class="flex min-w-0 items-center gap-2">
								<a class="hover:text-foreground text-muted-foreground font-mono text-xs" href={accountUrl(h.address)} title={h.address}>{short(h.address)}</a>
								{#if h.tag}<Badge>{TAG[h.tag]}</Badge>{/if}
							</span>
						</td>
						<td class="px-3 text-right tabular-nums max-sm:hidden" title={h.amount}>{fmtAmount(h.amount, 2)}</td>
						<td class="px-3">
							<span class="flex items-center justify-end gap-2">
								<Meter value={top > 0 ? h.share / top : 0} label="Share of the supply" size="sm" class="w-16 max-sm:hidden" tone={h.tag === 'curve' || h.tag === 'pool' ? 'bg-foreground/35' : undefined} />
								<span class="w-14 text-right tabular-nums">{h.share > 0 && h.share < 0.0001 ? '<0.01%' : fmtPct(h.share)}</span>
							</span>
						</td>
					</tr>
				{/each}
			{:else}
				{#each { length: 10 }, i (i)}
					<tr class="h-9 border-b last:border-0" aria-hidden="true">
						<td class="px-3"><span class="skeleton ml-auto block h-3 w-4 rounded"></span></td>
						<td class="px-3"><span class="skeleton block h-3 w-28 rounded"></span></td>
						<td class="px-3 max-sm:hidden"><span class="skeleton ml-auto block h-3 w-20 rounded"></span></td>
						<td class="px-3"><span class="skeleton ml-auto block h-3 w-24 rounded"></span></td>
					</tr>
				{/each}
			{/if}
		</tbody>
	</table>
	{#if missing}
		<p class="bg-band text-muted-foreground border-t px-3 py-2 text-xs">Another {missing < 0.0001 ? '<0.01%' : fmtPct(missing)} is in wallets still being looked up.</p>
	{/if}
{/if}
