<script lang="ts">
	import BridgeIcon from '$lib/icons/arrow-left-right-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtSmall, short, toHuman } from '$lib/format'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import { tokenView } from '../evm-token'
	import { LINK, ROW_LINK, addressPath, txPath } from '../links'
	import TokenSymbol from '../TokenSymbol.svelte'
	import { timeOf, type BsTransferItem } from './api'
	import Direction from './Direction.svelte'
	import PagedList from './PagedList.svelte'
	import type { BsPager } from './pager.svelte'
	import SkeletonRows from './SkeletonRows.svelte'
	import When from './When.svelte'

	// Token transfers (Blockscout): an address's, both ways (with In/Out/Self), or a token contract's own. Each row: the
	// transaction, a Mint/Burn or method badge when it isn't a plain transfer, age and block, from → to, the amount
	// (ERC-20 in whole tokens, an NFT's #id, ERC-1155 "n × #id") and the token, its picture first.
	// Props: pager, self? (the page's address; unset for a token's own transfers), now (ms).
	let { pager, self, now }: { pager: BsPager<BsTransferItem>; self?: string; now: number } = $props()

	const PLAIN = new Set(['transfer', 'transferFrom', 'safeTransferFrom', 'safeBatchTransferFrom'])
	const KIND: Record<string, string> = { token_minting: 'Mint', token_burning: 'Burn', token_spawning: 'Spawn' }

	/** The badge under the hash: a mint or burn, else the method when it isn't a plain transfer. */
	const tag = (t: BsTransferItem) => KIND[t.type] ?? (t.method && !PLAIN.has(t.method) ? t.method : undefined)

	/** The amount moved, and its exact value for the title. */
	function amount(t: BsTransferItem): { text: string; exact: string } {
		const id = t.total?.token_id ?? undefined
		const value = t.total?.value
		const decimals = Number(t.total?.decimals ?? t.token.decimals ?? 0)
		const exact = value !== undefined && /^\d+$/.test(value) ? toHuman(value, decimals) : undefined
		if (id !== undefined && id !== null) {
			const nft = `#${short(id, 8, 4)}`
			return { text: exact && t.token.type === 'ERC-1155' ? `${fmtSmall(exact)} × ${nft}` : nft, exact: `${exact && t.token.type === 'ERC-1155' ? `${exact} × ` : ''}#${id}` }
		}
		return { text: exact ? fmtSmall(exact) : '–', exact: exact ?? '' }
	}
</script>

<PagedList {pager} what="token transfers" icon={BridgeIcon}>
	<div class="relative overflow-x-auto">
		<table class="w-full table-fixed text-[13px] sm:min-w-[46rem] xl:min-w-[52rem]">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="h-8 w-40 px-3 text-left font-normal max-xl:w-36 max-sm:w-auto">Transaction</th>
					<th class="h-8 w-28 px-3 text-left font-normal max-xl:w-26 max-sm:hidden">Age</th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">From</th>
					<th class="h-8 w-16 px-0 font-normal max-xl:w-12 max-sm:hidden"><span class="sr-only">Direction</span></th>
					<th class="h-8 px-3 text-left font-normal max-sm:hidden">To</th>
					<th class="h-8 w-36 px-3 text-right font-normal sm:max-xl:w-32">Amount</th>
					<th class="h-8 w-40 px-3 text-left font-normal max-xl:w-28">Token</th>
				</tr>
			</thead>
			<tbody>
				{#if pager.items}
					{#each pager.items as t, i (i)}
						{@const label = tag(t)}
						{@const qty = amount(t)}
						{@const token = tokenView(t.token)}
						<tr class="hover:bg-foreground/[0.04] relative border-b leading-4 last:border-0">
							<td class="px-3 py-2">
								<a href={txPath(t.transaction_hash)} class={[LINK, ROW_LINK, 'block w-fit font-mono text-xs']} title={t.transaction_hash}>{short(t.transaction_hash, 8, 6)}</a>
								{#if label}
									<Badge class="flex h-4 w-fit max-w-full px-1 text-[10px] {label.startsWith('0x') ? 'font-mono' : ''}" title={label}><span class="min-w-0 truncate">{label}</span></Badge>
								{/if}
							</td>
							<td class="px-3 py-2 tabular-nums max-sm:hidden"><When time={timeOf(t.timestamp)} block={t.block_number} {now} /></td>
							<td class="px-3 py-2 max-sm:hidden"><EvmAddressLink address={t.from} /></td>
							<td class="px-0 py-2 text-center max-sm:hidden"><Direction {self} from={t.from.hash} to={t.to.hash} /></td>
							<td class="px-3 py-2 max-sm:hidden"><EvmAddressLink address={t.to} /></td>
							<td class="truncate px-3 py-2 text-right font-medium tabular-nums" title={qty.exact}>{qty.text}</td>
							<td class="px-3 py-2">
								<a href={addressPath(t.token.address_hash)} class={[LINK, 'relative z-10 flex w-fit max-w-full min-w-0 items-center gap-2']} title={t.token.name ?? t.token.address_hash}>
									<TokenIcon {token} class="size-6" />
									<span class="min-w-0">
										<TokenSymbol token={t.token} class="block truncate" />
										<span class="text-muted-foreground block text-xs">{t.token.type}</span>
									</span>
								</a>
							</td>
						</tr>
					{/each}
				{:else}
					<SkeletonRows columns={[{ width: 'w-28' }, { width: 'w-14', wide: true }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-10', lines: 1, wide: true }, { width: 'w-24', lines: 1, wide: true }, { width: 'w-20', right: true, lines: 1 }, { width: 'w-20' }]} />
				{/if}
			</tbody>
		</table>
	</div>
</PagedList>
