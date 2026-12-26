<script lang="ts">
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import ImageIcon from '$lib/icons/image-line.svelte'
	import { untrack } from 'svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtPrice, fmtSmall, fmtUsd, short, toHuman } from '$lib/format'
	import { tokenView } from '../evm-token'
	import { ROW_LINK, addressPath } from '../links'
	import TokenSymbol from '../TokenSymbol.svelte'
	import { priceOf, usdOf, type BsBalanceItem, type BsCollectionItem } from './api'
	import type { BsPager } from './pager.svelte'
	import SkeletonRows from './SkeletonRows.svelte'

	// An address's tokens (Blockscout): fungible balances first, largest USD value first, with the total on top; then
	// its NFT collections with a few of the ids it holds. Each token links to its contract's page. USD prices are
	// Blockscout's when it has one, else the app's for the same token. Inside the page's tabs box: no box of its own.
	// Props: balances, collections (the two pagers).
	let { balances, collections }: { balances: BsPager<BsBalanceItem>; collections: BsPager<BsCollectionItem> } = $props()

	const SHOWN_IDS = 3

	$effect(() => {
		const lists = [balances, collections]
		untrack(() => lists.forEach((l) => l.start()))
	})

	const rows = $derived(
		(balances.items ?? [])
			.map((b) => ({ ...b, usd: usdOf(b.token, b.value), view: tokenView(b.token) }))
			.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1)),
	)
	const total = $derived(rows.some((r) => r.usd !== undefined) ? rows.reduce((sum, r) => sum + (r.usd ?? 0), 0) : undefined)

	const ready = $derived(!!balances.items && !!collections.items)
	const failed = $derived(!balances.items && !!balances.error ? balances : !collections.items && !!collections.error ? collections : undefined)
	/** The list "Show more" continues: balances until they are all in, then collections. */
	const pending = $derived(balances.more || (balances.error && balances.items) ? balances : collections.more || (collections.error && collections.items) ? collections : undefined)

	const amount = (b: BsBalanceItem) => toHuman(b.value, Number(b.token.decimals ?? 0))
</script>

{#if failed}
	<LoadError what="the tokens" error={failed.error} onretry={() => void failed.next()} />
{:else if ready && !rows.length && !collections.items?.length}
	<EmptyState title="No tokens" icon={CoinsIcon} />
{:else}
	{#if total !== undefined}
		<div class="flex h-9 items-center justify-between gap-3 border-b px-3">
			<span class="text-muted-foreground text-xs">{balances.more ? 'Value of tokens shown' : 'Total value'}</span>
			<span class="font-medium tabular-nums">{fmtUsd(total)}</span>
		</div>
	{/if}
	{#if !ready || rows.length}
		<div class="overflow-x-auto">
			<table class="w-full table-fixed text-[13px] sm:min-w-[32rem]">
				<thead class="text-muted-foreground text-xs">
					<tr class="border-b">
						<th class="h-8 px-3 text-left font-normal">Token</th>
						<th class="h-8 w-28 px-3 text-right font-normal max-sm:hidden">Price</th>
						<th class="h-8 w-40 px-3 text-right font-normal max-sm:w-28">Balance</th>
						<th class="h-8 w-28 px-3 text-right font-normal">Value</th>
					</tr>
				</thead>
				<tbody>
					{#if ready}
						{#each rows as b, i (i)}
							{@const price = priceOf(b.token)}
							<tr class="hover:bg-foreground/[0.04] relative border-b leading-4 last:border-0">
								<td class="px-3 py-2">
									<a href={addressPath(b.token.address_hash)} class={[ROW_LINK, 'flex min-w-0 items-center gap-2.5']}>
										<TokenIcon token={b.view} class="size-6" />
										<span class="min-w-0">
											<TokenSymbol token={b.token} class="block truncate font-medium underline-offset-2 hover:underline" />
											<span class="text-muted-foreground block truncate text-xs">{b.token.name ?? b.token.type}</span>
										</span>
									</a>
								</td>
								<td class="text-muted-foreground truncate px-3 py-2 text-right text-xs tabular-nums max-sm:hidden">{price !== undefined ? `$${fmtPrice(price)}` : '–'}</td>
								<td class="truncate px-3 py-2 text-right tabular-nums" title={amount(b)}>{fmtSmall(amount(b))}</td>
								<td class="truncate px-3 py-2 text-right tabular-nums">{b.usd !== undefined ? fmtUsd(b.usd) : '–'}</td>
							</tr>
						{/each}
					{:else}
						<SkeletonRows rows={5} columns={[{ width: 'w-28' }, { width: 'w-14', right: true, lines: 1, wide: true }, { width: 'w-20', right: true, lines: 1 }, { width: 'w-14', right: true, lines: 1 }]} />
					{/if}
				</tbody>
			</table>
		</div>
	{/if}
	{#if collections.items?.length}
		<div class={['overflow-x-auto', rows.length && 'border-t']}>
			<table class="w-full table-fixed text-[13px] sm:min-w-[32rem]">
				<thead class="text-muted-foreground text-xs">
					<tr class="border-b">
						<th class="h-8 px-3 text-left font-normal">NFTs</th>
						<th class="h-8 w-28 px-3 text-right font-normal max-sm:w-16">Items</th>
						<th class="h-8 w-68 px-3 text-right font-normal max-sm:hidden">IDs</th>
					</tr>
				</thead>
				<tbody>
					{#each collections.items as c, i (i)}
						{@const ids = c.token_instances.slice(0, SHOWN_IDS)}
						{@const rest = Number(c.amount) - ids.length}
						{@const collection = tokenView(c.token)}
						<tr class="hover:bg-foreground/[0.04] relative border-b leading-4 last:border-0">
							<td class="px-3 py-2">
								<a href={addressPath(c.token.address_hash)} class={[ROW_LINK, 'flex min-w-0 items-center gap-2.5']}>
									{#if collection.logo}<TokenIcon token={collection} class="size-6" />{:else}<IconTile icon={ImageIcon} size="sm" />{/if}
									<span class="min-w-0">
										<span class="block truncate font-medium underline-offset-2 hover:underline">{c.token.name || c.token.symbol || short(c.token.address_hash)}</span>
										<span class="text-muted-foreground block truncate text-xs">{c.token.type}</span>
									</span>
								</a>
							</td>
							<td class="px-3 py-2 text-right tabular-nums max-sm:pr-3">{Number(c.amount).toLocaleString('en-US')}</td>
							<td class="text-muted-foreground truncate px-3 py-2 text-right text-xs tabular-nums max-sm:hidden" title={c.token_instances.map((t) => `#${t.id}`).join(', ')}>
								{ids.map((t) => `#${short(t.id, 8, 4)}`).join(', ')}{#if rest > 0}<span> +{rest.toLocaleString('en-US')}</span>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
	{#if pending}<More loading={pending.loading} error={pending.error} onclick={() => void pending.next()} />{/if}
{/if}
