<script lang="ts">
	import LoadError from '$lib/components/LoadError.svelte'
	import { fmtPct } from '$lib/format'
	import { shareOf, type Ranked } from '$lib/features/holders/holders'
	import HolderTable from '$lib/features/holders/components/HolderTable.svelte'
	import { parseAccount } from '$lib/features/portfolio/address'
	import type { TokenHolders } from '../address/holders'

	// A token's 100 biggest holders with their share of the supply, inside the address page's Holders tab, which says how
	// many there are (no box of its own). Under them, the way to all of them: the Token holders tool. A long list is still
	// being read by our server the first time: then it says how far it is.
	// Props: holders (undefined while they load), denom, decimals, error?, onretry.
	interface Props {
		holders: TokenHolders | undefined
		denom: string
		decimals: number
		error?: string
		onretry: () => void
	}
	let { holders, denom, decimals, error = '', onretry }: Props = $props()

	const list = $derived(holders?.state === 'ready' ? holders : undefined)
	const rows = $derived<Ranked[]>((list?.top ?? []).map((h, i) => ({ address: parseAccount(h.address)?.injective ?? h.address, amount: BigInt(h.amount), rank: i + 1 })))
	const supply = $derived(BigInt(list?.supply ?? 0))
	const missing = $derived(shareOf(BigInt(list?.missing ?? 0), supply))
</script>

{#if error && !list}
	<LoadError what="the holders" {error} {onretry} />
{:else}
	{#if holders?.state === 'reading'}
		<p class="text-muted-foreground flex h-9 items-center border-b px-3" role="status">Reading the list of holders, {holders.read.toLocaleString('en-US')} so far…</p>
	{/if}
	<HolderTable {rows} whole={supply} largest={rows[0]?.amount ?? 0n} {decimals} loading={!list} empty="No holders yet" />
	{#if list && (missing || list.total > rows.length)}
		<p class="bg-band text-muted-foreground flex h-8 items-center justify-between gap-3 border-t px-3 text-xs">
			{#if missing}<span class="min-w-0 truncate">Another {missing < 0.0001 ? '<0.01%' : fmtPct(missing)} is in wallets still being looked up.</span>{/if}
			{#if list.total > rows.length}<a class="hover:text-foreground shrink-0 transition-colors" href="/holders?token={encodeURIComponent(denom)}">All {list.total.toLocaleString('en-US')} in Token holders</a>{/if}
		</p>
	{/if}
{/if}
