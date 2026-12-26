<script lang="ts">
	// A transaction by hash: the Cosmos transaction if the explorer API has it, else the EVM transaction with that hash.
	// One that is both has a switch to its other side. Not found, it is looked for again for a while: the explorer API
	// gets a new transaction a few seconds after its block.
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { wide } from '$lib/page-bar.svelte'
	import { resource } from '$lib/resource.svelte'
	import { clock } from '$lib/features/explorer/clock.svelte'
	import Search from '$lib/features/explorer/home/Search.svelte'
	import { txHash, txPath } from '$lib/features/explorer/links'
	import CosmosTx from '$lib/features/explorer/tx/CosmosTx.svelte'
	import { findTx } from '$lib/features/explorer/tx/data'
	import EvmTx from '$lib/features/explorer/tx/EvmTx.svelte'
	import RawButton from '$lib/features/explorer/tx/RawButton.svelte'

	const AGAIN_MS = 2_000
	const AGAIN_TIMES = 10

	const time = clock()
	const hash = $derived(txHash(page.params.hash ?? ''))
	const found = resource(
		() => (hash ? `explorer:tx:${hash}` : undefined),
		(signal) => findTx(hash!, signal),
	)
	const view = $derived(found.value)

	// Not found: looked for again every 2 s for 20 s, then on request.
	let tries = $state(0)
	$effect(() => {
		void hash
		tries = 0
	})
	const looking = $derived(view?.kind === 'missing' && tries < AGAIN_TIMES)
	$effect(() => {
		if (!looking || found.loading) return
		const timer = setTimeout(() => {
			tries++
			void found.refresh()
		}, AGAIN_MS)
		return () => clearTimeout(timer)
	})

	/** Its other side: the EVM transaction a Cosmos one is, or the Cosmos one an EVM one is. */
	const other = $derived(view?.kind === 'cosmos' ? view.evmHash : view?.kind === 'evm' ? view.cosmos?.hash : undefined)
	const side = $derived(view?.kind === 'evm' ? 'evm' : 'cosmos')
</script>

<svelte:head><title>Transaction · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title="Transaction" back={{ href: '/explorer', label: 'Explorer' }}>
		{#snippet actions()}
			{#if view?.kind === 'missing'}
				<Search />
			{:else if hash}
				{#if wide.current}<Search class="w-64 max-lg:hidden" />{/if}
				{#if other}
					<SegmentedTabs
						size="sm"
						label="Side of the transaction"
						options={[
							{ value: 'cosmos', label: 'Cosmos' },
							{ value: 'evm', label: 'EVM' },
						]}
						value={side}
						onchange={() => goto(txPath(other))}
					/>
				{/if}
				{#if view}<RawButton value={view.tx} />{/if}
			{/if}
		{/snippet}
	</PageHeader>

	{#if !hash}
		<div class="surface"><EmptyState title="Not a transaction hash" icon={SearchIcon} /></div>
	{:else if view?.kind === 'cosmos'}
		<CosmosTx tx={view.tx} now={time.now} />
	{:else if view?.kind === 'evm'}
		<EvmTx tx={view.tx} cosmos={view.cosmos} now={time.now} />
	{:else if view?.kind === 'missing'}
		<div class="surface flex flex-col items-center gap-2 px-4 py-10 text-center">
			<p class="font-medium">No transaction with this hash yet</p>
			<p class="text-muted-foreground max-w-md font-mono text-[11px] leading-4 [overflow-wrap:anywhere]">{hash}</p>
			<p class="text-muted-foreground max-w-sm text-xs leading-5">A new one takes a few seconds to appear.</p>
			{#if looking}
				<p class="text-muted-foreground flex items-center gap-2 text-xs leading-5"><span class="live"></span>Looking for it…</p>
			{:else}
				<button type="button" class="text-xs underline-offset-2 hover:underline" onclick={() => ((tries = 0), found.refresh())}>Look again</button>
			{/if}
		</div>
	{:else if found.error}
		<div class="surface"><LoadError what="the transaction" error={found.error} onretry={() => found.refresh()} /></div>
	{:else}
		<!-- The summary's shape: status line, sentence, signer and hash beside four cells; then a box below. -->
		<div class="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
			<div class="surface grid min-w-0 overflow-clip lg:grid-cols-[minmax(0,1fr)_24rem]">
				<div class="flex flex-col justify-between gap-3 p-3">
					<span class="skeleton h-4 w-48"></span>
					<div class="flex items-start gap-3"><span class="skeleton size-9 shrink-0 rounded-md"></span><span class="skeleton mt-1 h-5 w-96 max-w-full"></span></div>
					<span class="skeleton h-4 w-64"></span>
					<span class="skeleton h-4 w-[28rem] max-w-full"></span>
				</div>
				<div class="bg-border grid grid-cols-2 gap-px border-t lg:border-t-0 lg:border-l [&>*]:bg-card">
					{#each { length: 4 }, i (i)}
						<div class="flex h-20 flex-col justify-between px-3 py-3"><span class="skeleton h-3 w-12"></span><span class="skeleton h-4 w-20"></span><span class="skeleton h-3 w-24"></span></div>
					{/each}
				</div>
			</div>
			<div class="surface h-48"></div>
		</div>
	{/if}
</div>
