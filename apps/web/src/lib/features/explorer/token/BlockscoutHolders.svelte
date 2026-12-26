<script lang="ts">
	import GroupIcon from '$lib/icons/group-line.svelte'
	import { untrack } from 'svelte'
	import { getAddress, type Hex } from 'viem'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtPct, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { evmCall } from '$lib/injective/rpc'
	import { refreshPrices, tokens } from '$lib/tokens/tokens.svelte'
	import { withSeparators } from '../contract/abi'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import { blockscoutPage, blockscoutToken, type BsAddress, type BsCursor, type BsTokenInfo } from '../evm'

	// The holders of a token our API has no list for (an NFT collection, an ERC-20 the app doesn't list that keeps its own
	// balances), from Blockscout, largest first, with each one's share of the supply: a bar against the largest holder's,
	// and the number. Inside the address page's Holders tab, which says the count: no box of its own.
	// Props: address (the token contract, 0x…).
	let { address }: { address: Hex } = $props()

	/** One holder; an ERC-1155 holder comes once per token id. */
	type Holder = { address: BsAddress; value: string; token_id: string | null }
	type Status = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string }

	const PAGE_ROWS = 8 // placeholder rows while the first page loads
	const TOTAL_SUPPLY = '0x18160ddd' // totalSupply()

	let token = $state.raw<BsTokenInfo>()
	/** The supply shares are of: Blockscout's, else (an NFT collection) the contract's own totalSupply(). */
	let supply = $state<bigint>()
	let holders = $state.raw<Holder[]>([])
	let next = $state.raw<BsCursor>()
	let status = $state.raw<Status>({ kind: 'loading' })
	let more = $state.raw<{ loading: boolean; error?: string }>({ loading: false })
	let attempt = $state(0)
	let controller: AbortController | undefined

	$effect(() => {
		const current = address
		void attempt
		const abort = new AbortController()
		controller = abort
		untrack(() => {
			status = { kind: 'loading' }
			token = undefined
			supply = undefined
			holders = []
			next = undefined
			more = { loading: false }
			void load(current, abort.signal)
		})
		return () => abort.abort()
	})

	async function load(contract: Hex, signal: AbortSignal) {
		try {
			const [info, page] = await Promise.all([
				blockscoutToken(contract, signal),
				blockscoutPage<Holder>(`/tokens/${contract}/holders`, undefined, signal),
				// Blockscout has no USD rates for Injective's tokens: the app's prices fill in (best effort, light).
				Object.keys(tokens.prices).length ? undefined : refreshPrices(),
			])
			if (signal.aborted) return
			token = info
			holders = page.items
			next = page.next
			status = { kind: 'ready' }
			const total = info?.total_supply ? BigInt(info.total_supply) : info?.type === 'ERC-721' ? await nftSupply(contract, signal) : undefined
			if (!signal.aborted) supply = total
		} catch (err) {
			if (!signal.aborted) status = { kind: 'error', message: err instanceof Error ? err.message : 'The request failed.' }
		}
	}

	/** An ERC-721's totalSupply() (ERC721Enumerable); undefined when it has none. */
	async function nftSupply(contract: Hex, signal: AbortSignal): Promise<bigint | undefined> {
		try {
			const data = await evmCall(contract, TOTAL_SUPPLY, { signal })
			return data.length === 66 ? BigInt(data) : undefined
		} catch {
			return undefined
		}
	}

	async function loadMore() {
		if (!next || more.loading || !controller) return
		const signal = controller.signal
		more = { loading: true }
		try {
			const page = await blockscoutPage<Holder>(`/tokens/${address}/holders`, next, signal)
			if (signal.aborted) return
			holders = [...holders, ...page.items]
			next = page.next
			more = { loading: false }
		} catch (err) {
			if (!signal.aborted) more = { loading: false, error: err instanceof Error ? err.message : 'The request failed.' }
		}
	}

	const fungible = $derived(token?.type === 'ERC-20' || token?.type === 'ERC-404')
	const decimals = $derived(fungible && token?.decimals != null ? Number(token.decimals) : 0)
	// A share of an ERC-1155's supply means little: each token id is its own supply.
	const showShare = $derived(!!supply && token?.type !== 'ERC-1155')
	const price = $derived.by(() => {
		if (!fungible) return undefined
		if (token?.exchange_rate) return Number(token.exchange_rate)
		return tokens.prices[`erc20:${getAddress(address)}`]
	})
	const showValue = $derived(price !== undefined && Number.isFinite(price))

	const human = (value: string) => toHuman(value, decimals)
	/** The largest holding (the list comes largest first): what each holder's bar is measured against. */
	const largest = $derived(holders.length ? BigInt(holders[0]!.value) : 0n)
	const barOf = (value: string) => (largest > 0n ? Number((BigInt(value) * 10_000n) / largest) / 10_000 : 0)

	function share(value: string): string {
		if (!supply) return '–'
		const ratio = Number((BigInt(value) * 100_000_000n) / supply) / 1e8
		return ratio > 0 && ratio < 0.0001 ? '<0.01%' : fmtPct(ratio)
	}
</script>

{#if status.kind === 'error'}
	<LoadError what="the holders" error={status.message} onretry={() => attempt++} />
{:else if status.kind === 'ready' && !holders.length}
	<EmptyState title="No holders yet" icon={GroupIcon} />
{:else}
	<div class="overflow-x-auto">
		<table class="w-full text-[13px]">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="h-8 w-12 pr-0 pl-3 text-left font-normal max-sm:hidden">#</th>
					<th class="h-8 px-3 text-left font-normal">Holder</th>
					<th class="h-8 w-px px-3 text-right font-normal whitespace-nowrap">Quantity</th>
					{#if showShare}<th class="h-8 w-px px-3 text-right font-normal">Share</th>{/if}
					{#if showValue}<th class="h-8 w-px px-3 text-right font-normal max-sm:hidden">Value</th>{/if}
				</tr>
			</thead>
			<tbody>
				{#if status.kind === 'loading'}
					{#each { length: PAGE_ROWS }, i (i)}
						<tr class="h-9 border-b last:border-0">
							<td colspan="5" class="px-3"><span class="skeleton block h-4 rounded-md"></span></td>
						</tr>
					{/each}
				{:else}
					{#each holders as holder, i (`${holder.address.hash}-${holder.token_id ?? ''}`)}
						<tr class="h-9 border-b last:border-0">
							<td class="text-muted-foreground pr-0 pl-3 tabular-nums max-sm:hidden">{i + 1}</td>
							<td class="max-w-0 px-3 leading-4">
								<EvmAddressLink address={holder.address} />
								{#if holder.token_id}<span class="text-muted-foreground block truncate text-xs" title={holder.token_id}>#{holder.token_id}</span>{/if}
							</td>
							<td class="px-3 text-right whitespace-nowrap tabular-nums">
								{#if fungible}
									<span title="{human(holder.value)} {token?.symbol ?? ''}">{fmtSmall(human(holder.value))}</span>
								{:else}
									{withSeparators(BigInt(holder.value))}
								{/if}
							</td>
							{#if showShare}
								<td class="px-3 text-right whitespace-nowrap tabular-nums">
									<span class="flex items-center justify-end gap-2">
										<Meter value={barOf(holder.value)} label="{share(holder.value)} of supply" size="sm" class="w-20 max-sm:hidden" />
										<span class="w-14">{share(holder.value)}</span>
									</span>
								</td>
							{/if}
							{#if showValue}
								<td class="px-3 text-right whitespace-nowrap tabular-nums max-sm:hidden">{fmtUsd(Number(human(holder.value)) * price!)}</td>
							{/if}
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
	</div>
	{#if next || more.error}<More loading={more.loading} error={more.error} onclick={loadMore} />{/if}
{/if}
