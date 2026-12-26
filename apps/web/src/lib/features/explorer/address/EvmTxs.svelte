<script lang="ts">
	import CodeIcon from '$lib/icons/code-s-slash-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import { fmtSmall, short, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { feePaid } from '../evm'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import { LINK, ROW_LINK, txPath } from '../links'
	import { txIcon } from '../tx-icon'
	import { timeOf, type BsTxItem } from './api'
	import Direction from './Direction.svelte'
	import PagedList from './PagedList.svelte'
	import type { BsPager } from './pager.svelte'
	import SkeletonRows from './SkeletonRows.svelte'
	import When from './When.svelte'

	// An address's EVM transactions, both ways (Blockscout): the method (with its icon) over the hash, age and block,
	// from → to with In/Out/Self, value and fee in INJ, failed ones marked. Props: pager, self (the page's address), now (ms).
	let { pager, self, now }: { pager: BsPager<BsTxItem>; self: string; now: number } = $props()

	/** What the transaction calls: Blockscout's method name or selector; a plain send or a creation in words. */
	function method(tx: BsTxItem): string {
		if (tx.method) return tx.method
		if (!tx.to) return 'Create contract'
		return BigInt(tx.value) > 0n ? 'Transfer' : '–'
	}

	const inj = (wei: string | bigint) => fmtSmall(toHuman(wei, INJ_DECIMALS))
</script>

<PagedList {pager} what="EVM transactions" icon={CodeIcon}>
	<div class="relative overflow-x-auto">
		<table class="w-full table-fixed text-[13px] sm:min-w-[44rem] xl:min-w-[52rem]">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="h-8 w-52 px-3 text-left font-normal max-sm:w-auto">Transaction</th>
					<th class="h-8 w-28 px-3 text-left font-normal">Age</th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">From</th>
					<th class="h-8 w-16 px-0 font-normal max-sm:hidden"><span class="sr-only">Direction</span></th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">To</th>
					<th class="h-8 w-32 px-3 text-right font-normal max-sm:w-28 max-sm:pr-3">Value</th>
					<th class="h-8 w-28 px-3 text-right font-normal max-xl:hidden">Fee</th>
				</tr>
			</thead>
			<tbody>
				{#if pager.items}
					{#each pager.items as tx, i (i)}
						{@const name = method(tx)}
						{@const target = tx.to ?? tx.created_contract}
						{@const fee = tx.status === null ? undefined : feePaid(tx.gas_limit, tx.max_fee_per_gas ?? tx.gas_price ?? '0')}
						<tr class="hover:bg-foreground/[0.04] relative border-b leading-4 last:border-0">
							<td class="px-3 py-2">
								<div class="flex min-w-0 items-center gap-2.5">
									<IconTile icon={txIcon(name, 'injective.evm')} size="sm" class="shrink-0 max-sm:hidden" />
									<div class="min-w-0">
										<span class="flex min-w-0 items-center gap-1">
											<span class={['truncate font-medium', name.startsWith('0x') && 'font-mono text-xs']} title={tx.decoded_input?.method_call ?? name}>{name}</span>
											{#if tx.status === 'error'}<Badge tone="destructive" class="h-4 px-1 text-[10px]" title={tx.result}>Failed</Badge>{/if}
										</span>
										<a href={txPath(tx.hash)} class={[LINK, ROW_LINK, 'text-muted-foreground block w-fit max-w-full truncate font-mono text-[11px]']} title={tx.hash}>{short(tx.hash, 8, 6)}</a>
									</div>
								</div>
							</td>
							<td class="px-3 py-2 tabular-nums"><When time={timeOf(tx.timestamp)} block={tx.block_number} {now} /></td>
							<td class="px-3 py-2 max-sm:hidden"><EvmAddressLink address={tx.from} /></td>
							<td class="px-0 py-2 text-center max-sm:hidden"><Direction {self} from={tx.from.hash} to={target?.hash} /></td>
							<td class="px-3 py-2 max-sm:hidden">
								{#if target}<EvmAddressLink address={target} />{:else}<span class="text-muted-foreground">–</span>{/if}
								{#if !tx.to}<span class="text-muted-foreground block text-xs">Created</span>{/if}
							</td>
							<td class={['truncate px-3 py-2 text-right font-medium tabular-nums max-sm:pr-3', tx.value === '0' && 'text-muted-foreground font-normal']} title="{toHuman(tx.value, INJ_DECIMALS)} INJ">{inj(tx.value)} INJ</td>
							<td class="text-muted-foreground truncate px-3 py-2 text-right text-xs tabular-nums max-xl:hidden" title={fee === undefined ? undefined : `${toHuman(fee, INJ_DECIMALS)} INJ`}>
								{fee === undefined ? '–' : inj(fee)}
							</td>
						</tr>
					{/each}
				{:else}
					<SkeletonRows columns={[{ width: 'w-32' }, { width: 'w-14' }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-10', lines: 1, wide: true }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-20', right: true, lines: 1 }, { width: 'w-16', right: true, lines: 1, wide: 'xl' }]} />
				{/if}
			</tbody>
		</table>
	</div>
</PagedList>
