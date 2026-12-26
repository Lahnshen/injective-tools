<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import More from '$lib/components/More.svelte'
	import { knownName } from '$lib/features/explorer/describe/lookups'
	import { fmtBrief, fmtPct, fmtSmall, short, toHuman } from '$lib/format'
	import GroupIcon from '$lib/icons/group-line.svelte'
	import { accountUrl } from '$lib/injective/config'
	import { shareOf, type Ranked } from '../holders'
	import { KIND_LABELS, kindOf } from '../kinds'

	// The holders, biggest first: rank, address (and who or what it is, where known), amount, share of `whole` with a bar against
	// the biggest holding. Only the rows shown are drawn, 50 more at a time, so a list of 60,000 stays smooth.
	// Props: rows, whole, largest (the biggest holding of all), decimals, me? (the connected account, inj1…), loading?,
	// empty (what an empty list says).
	interface Props {
		rows: Ranked[]
		whole: bigint
		largest: bigint
		decimals: number
		me?: string
		loading?: boolean
		empty: string
	}
	let { rows, whole, largest, decimals, me, loading = false, empty }: Props = $props()

	const STEP = 50
	let shown = $state(STEP)
	// Another list (a filter, a search) starts at its top again.
	$effect(() => {
		void rows
		shown = STEP
	})
	const visible = $derived(rows.slice(0, shown))
</script>

{#if !loading && !rows.length}
	<EmptyState icon={GroupIcon} title={empty} />
{:else}
	<div class="@container">
		<table class="w-full table-fixed text-[13px]">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="h-8 w-14 pl-3 text-left font-normal max-sm:hidden">#</th>
					<th class="h-8 px-3 text-left font-normal sm:pl-0">Address</th>
					<th class="h-8 w-36 px-3 text-right font-normal max-sm:w-28">Amount</th>
					<th class="h-8 w-40 pr-3 text-right font-normal max-sm:w-20">Share</th>
				</tr>
			</thead>
			<tbody>
				{#if loading}
					{#each { length: 12 }, i (i)}
						<tr class="h-9 border-b last:border-0">
							<td class="pl-3 max-sm:hidden"><span class="skeleton block h-3.5 w-6 rounded-sm"></span></td>
							<td class="px-3 sm:pl-0"><span class="skeleton block h-3.5 w-48 max-w-full rounded-sm"></span></td>
							<td class="px-3"><span class="skeleton ml-auto block h-3.5 w-20 rounded-sm"></span></td>
							<td class="pr-3"><span class="skeleton ml-auto block h-3.5 w-24 max-w-full rounded-sm"></span></td>
						</tr>
					{/each}
				{:else}
					{#each visible as h (h.address)}
						{@const kind = kindOf(h.address)}
						{@const exact = toHuman(h.amount, decimals)}
						{@const share = shareOf(h.amount, whole)}
						<tr class="h-9 border-b last:border-0">
							<td class="text-muted-foreground pl-3 tabular-nums max-sm:hidden">{h.rank.toLocaleString('en-US')}</td>
							<td class="px-3 sm:pl-0">
								<span class="flex min-w-0 items-center gap-2">
									<a href={accountUrl(h.address)} class="min-w-0 truncate font-mono text-xs underline-offset-2 hover:underline" title={h.address}>
										<span class="@max-[40rem]:hidden">{h.address}</span><span class="@min-[40rem]:hidden">{short(h.address, 10, 6)}</span>
									</a>
									{#if h.address === me}<Badge tone="long">You</Badge>{/if}
									{#if kind}<Badge>{knownName(h.address) ?? KIND_LABELS[kind]}</Badge>{/if}
								</span>
							</td>
							<td class="truncate px-3 text-right tabular-nums" title={exact}>
								{Number(exact) < 1 ? fmtSmall(exact) : fmtBrief(exact)}
							</td>
							<td class="pr-3">
								<span class="flex items-center justify-end gap-2.5">
									<Meter value={shareOf(h.amount, largest)} label="Against the biggest holding" size="sm" class="w-16 max-sm:hidden" />
									<span class="w-16 text-right tabular-nums">{share > 0 && share < 0.0001 ? '<0.01%' : fmtPct(share)}</span>
								</span>
							</td>
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
		{#if rows.length > shown}
			<More label="Show more ({(rows.length - shown).toLocaleString('en-US')} left)" onclick={() => (shown += STEP)} />
		{/if}
	</div>
{/if}
