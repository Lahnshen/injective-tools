<script lang="ts">
	import GitMergeIcon from '$lib/icons/git-merge-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import { fmtSmall, short, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import { LINK, ROW_LINK, txPath } from '../links'
	import { timeOf, type BsInternalItem } from './api'
	import Direction from './Direction.svelte'
	import PagedList from './PagedList.svelte'
	import type { BsPager } from './pager.svelte'
	import SkeletonRows from './SkeletonRows.svelte'
	import When from './When.svelte'

	// Calls and creations made inside transactions that touch an address (Blockscout): the parent transaction and the
	// call's type, age and block, from → to (a creation's new contract) with In/Out/Self, the INJ it moved, failed ones
	// marked. Props: pager, self (the page's address), now (ms).
	let { pager, self, now }: { pager: BsPager<BsInternalItem>; self: string; now: number } = $props()
</script>

<PagedList {pager} what="internal transactions" icon={GitMergeIcon}>
	<div class="relative overflow-x-auto">
		<table class="w-full table-fixed text-[13px] sm:min-w-[46rem]">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="h-8 w-40 px-3 text-left font-normal max-sm:w-auto">Parent transaction</th>
					<th class="h-8 w-28 px-3 text-left font-normal">Age</th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">From</th>
					<th class="h-8 w-16 px-0 font-normal max-sm:hidden"><span class="sr-only">Direction</span></th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">To</th>
					<th class="h-8 w-36 px-3 text-right font-normal">Value</th>
				</tr>
			</thead>
			<tbody>
				{#if pager.items}
					{#each pager.items as call, i (i)}
						{@const target = call.to ?? call.created_contract}
						<tr class="hover:bg-foreground/[0.04] relative border-b leading-4 last:border-0">
							<td class="px-3 py-2">
								<a href={txPath(call.transaction_hash)} class={[LINK, ROW_LINK, 'block w-fit font-mono text-xs']} title={call.transaction_hash}>{short(call.transaction_hash, 8, 6)}</a>
								<span class="flex min-w-0 items-center gap-1">
									<span class="text-muted-foreground truncate text-xs">{call.type}</span>
									{#if !call.success}<Badge tone="destructive" class="h-4 px-1 text-[10px]" title={call.error ?? undefined}>Failed</Badge>{/if}
								</span>
							</td>
							<td class="px-3 py-2 tabular-nums"><When time={timeOf(call.timestamp)} block={call.block_number} {now} /></td>
							<td class="px-3 py-2 max-sm:hidden"><EvmAddressLink address={call.from} /></td>
							<td class="px-0 py-2 text-center max-sm:hidden"><Direction {self} from={call.from.hash} to={target?.hash} /></td>
							<td class="px-3 py-2 max-sm:hidden">
								{#if target}<EvmAddressLink address={target} />{:else}<span class="text-muted-foreground">–</span>{/if}
								{#if !call.to && call.created_contract}<span class="text-muted-foreground block text-xs">Created</span>{/if}
							</td>
							<td class={['truncate px-3 py-2 text-right font-medium tabular-nums', call.value === '0' && 'text-muted-foreground font-normal']} title="{toHuman(call.value, INJ_DECIMALS)} INJ">
								{fmtSmall(toHuman(call.value, INJ_DECIMALS))} INJ
							</td>
						</tr>
					{/each}
				{:else}
					<SkeletonRows columns={[{ width: 'w-28' }, { width: 'w-14' }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-10', lines: 1, wide: true }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-20', right: true, lines: 1 }]} />
				{/if}
			</tbody>
		</table>
	</div>
</PagedList>
