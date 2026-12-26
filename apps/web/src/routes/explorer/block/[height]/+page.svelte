<script lang="ts">
	// One block: its figures (time, proposer, transactions, failed, gas, time since the block before), then what was in
	// it: a bar split by kind, whose legend filters the table of its transactions (Cosmos and EVM in one list), 25 at a
	// time. ‹ › and the arrow keys go to the blocks around it.
	import ArrowLeftIcon from '$lib/icons/arrow-left-s-line.svelte'
	import ArrowRightIcon from '$lib/icons/arrow-right-s-line.svelte'
	import BlockIcon from '$lib/icons/box-3-line.svelte'
	import TxsIcon from '$lib/icons/file-list-3-line.svelte'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import Check from '$lib/components/Check.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import More from '$lib/components/More.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { wide } from '$lib/page-bar.svelte'
	import { resource } from '$lib/resource.svelte'
	import { allBlockTxs, blockCosts, loadBlock } from '$lib/features/explorer/block/data'
	import { clock } from '$lib/features/explorer/clock.svelte'
	import Search from '$lib/features/explorer/home/Search.svelte'
	import { KIND_LABELS, inPart, kindCounts, type Kind } from '$lib/features/explorer/kinds'
	import { blockPath, height as fmtHeight } from '$lib/features/explorer/links'
	import TxTable from '$lib/features/explorer/TxTable.svelte'

	const time = clock()
	const height = $derived(/^\d+$/.test(page.params.height ?? '') ? Number(page.params.height) : 0)

	const info = resource(
		() => (height ? `explorer:block:${height}` : undefined),
		(signal) => loadBlock(height, signal),
	)
	const txs = resource(
		() => (height ? `explorer:block-txs:${height}` : undefined),
		(signal) => allBlockTxs(height, signal),
	)
	const costs = resource(
		() => (height ? `explorer:block-costs:${height}` : undefined),
		(signal) => blockCosts(height, signal),
	)
	const b = $derived(info.value?.block)
	const missing = $derived(!info.value && /no such block|not found/i.test(info.error))
	const hasNext = $derived(!!info.value && (!info.value.latest || height < info.value.latest))

	// The bar's parts, at most seven; a part chosen in the legend filters the table.
	const PART_COLORS = ['bg-(--chart-1)', 'bg-(--chart-2)', 'bg-(--chart-3)', 'bg-(--chart-4)', 'bg-(--chart-5)', 'bg-(--chart-6)', 'bg-(--chart-7)']
	const parts = $derived(kindCounts(txs.value ?? []))
	const colour = (kind: Kind, i: number) => (kind === 'other' ? 'bg-muted-foreground/40' : PART_COLORS[i])
	let kind = $state<Kind>()
	let failedOnly = $state(false)
	const FIRST = 25
	let count = $state(FIRST)
	$effect(() => {
		void height
		kind = undefined
		failedOnly = false
		count = FIRST
	})
	const list = $derived((txs.value ?? []).filter((tx) => (!kind || inPart(tx, kind, parts)) && (!failedOnly || tx.code !== 0)))
	const failed = $derived(txs.value?.filter((tx) => tx.code !== 0).length)

	function onkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !height || document.querySelector('[role="dialog"]')) return
		const target = e.target as HTMLElement | null
		if (target?.closest('input, textarea, select, [contenteditable], [role="slider"], [role="tablist"], [role="radiogroup"]')) return
		if (e.key === 'ArrowLeft' && height > 1) void goto(blockPath(height - 1))
		if (e.key === 'ArrowRight' && hasNext) void goto(blockPath(height + 1))
	}
	const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`
</script>

<svelte:head><title>Block {height ? fmtHeight(height) : ''} · Injective Tools</title></svelte:head>
<svelte:window {onkeydown} />

{#snippet legend()}
	<ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs">
		{#each parts as p, i (p.kind)}
			<li>
				<button
					type="button"
					class={['-my-1 flex items-center gap-1.5 py-1 leading-4 transition-opacity duration-100', kind && kind !== p.kind && 'opacity-40']}
					aria-pressed={kind === p.kind}
					onclick={() => ((kind = kind === p.kind ? undefined : p.kind), (count = FIRST))}
				>
					<span class={['size-2', colour(p.kind, i)]}></span>
					{KIND_LABELS[p.kind]}<span class="text-muted-foreground tabular-nums">{p.count}</span>
				</button>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet filters()}
	<Check bind:checked={failedOnly} disabled={!failed}><span class="text-xs">Failed only</span></Check>
{/snippet}

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title={height ? `Block ${fmtHeight(height)}` : 'Block'} back={{ href: '/explorer', label: 'Explorer' }}>
		{#snippet actions()}
			{#if wide.current}<Search class="max-lg:hidden" />{/if}
			{#if height}
				<Button href={height > 1 ? blockPath(height - 1) : undefined} disabled={height <= 1} variant="outline" size="icon-sm" aria-label="Previous block" title="Previous block (←)">
					<ArrowLeftIcon />
				</Button>
				<Button href={hasNext ? blockPath(height + 1) : undefined} disabled={!hasNext} variant="outline" size="icon-sm" aria-label="Next block" title="Next block (→)">
					<ArrowRightIcon />
				</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if !height}
		<div class="surface"><EmptyState title="Not a block height" icon={BlockIcon} /></div>
	{:else if missing}
		<div class="surface">
			<EmptyState title="Block not found" icon={BlockIcon} body="It may not be made yet.">
				{#snippet action()}<Button variant="outline" size="xs" onclick={() => info.refresh()}>Look again</Button>{/snippet}
			</EmptyState>
		</div>
	{:else if info.error && !b}
		<div class="surface"><LoadError what="the block" error={info.error} onretry={() => info.refresh()} /></div>
	{:else}
		<div class="flex flex-col gap-3">
			<Stats>
				<Stat label="Time" value={b ? `${fmtAge(b.block_unix_timestamp, time.now)} ago` : ''} title={b ? fmtExactTime(b.block_unix_timestamp) : undefined} loading={!b} />
				<Stat label="Proposer" value={b ? b.moniker || 'Unknown' : ''} title={b?.proposer} loading={!b} />
				<Stat label="Transactions" value={b ? b.num_txs.toLocaleString('en-US') : ''} loading={!b} />
				<Stat label="Failed" value={failed === undefined ? '' : failed.toLocaleString('en-US')} tone={failed ? 'short' : 'default'} loading={failed === undefined && !txs.error} />
				<!-- The node keeps a day or so of blocks: an older one's gas and fees are gone. -->
				{#if !costs.error}<Stat label="Gas used" value={costs.value ? costs.value.gasUsed.toLocaleString('en-US') : ''} loading={!costs.value} />{/if}
				<Stat label="After the last" value={info.value?.after !== undefined ? seconds(info.value.after) : b ? '–' : ''} loading={!b} />
			</Stats>

			<Section title="What was in it" count={b?.num_txs} actions={filters}>
				{#if txs.error && !txs.value}
					<LoadError what="its transactions" error={txs.error} onretry={() => txs.refresh()} />
				{:else if b && b.num_txs === 0}
					<EmptyState title="No transactions" icon={TxsIcon} />
				{:else}
					{#if txs.value?.length}
						<div class="flex flex-col gap-2 border-b px-3 pt-3 pb-2">
							<Meter value={parts.map((p, i) => ({ share: p.count / txs.value!.length, class: colour(p.kind, i), title: `${KIND_LABELS[p.kind]}: ${p.count}` }))} label="Transactions by kind" size="lg" />
							{@render legend()}
						</div>
					{:else}
						<div class="flex flex-col gap-2 border-b px-3 pt-3 pb-2" aria-hidden="true"><span class="skeleton h-2 w-full"></span><span class="skeleton h-4 w-64"></span></div>
					{/if}
					{#if txs.value && !list.length}
						<EmptyState title="None of these" icon={TxsIcon} />
					{:else}
						<TxTable txs={txs.value ? list.slice(0, count) : undefined} now={time.now} mode="block" costs={costs.value?.byHash ?? (costs.error ? new Map() : undefined)} rows={Math.min(FIRST, Math.max(1, b?.num_txs ?? 8))} />
						{#if list.length > count}<More label="Show more ({(list.length - count).toLocaleString('en-US')} left)" onclick={() => (count += 100)} />{/if}
					{/if}
				{/if}
			</Section>
		</div>
	{/if}
</div>
