<script lang="ts">
	// Blocks as they come: a bar per block, as high as its transactions, the newest on the right, gliding left as new ones
	// arrive. A block whose count isn't known yet is a line, and grows a second later when it is. The title bar shows
	// the block under the pointer, else the newest one counted: its numbers in fixed slots, so nothing shifts. A click opens
	// the block.
	import LiveBars from '$lib/components/charts/LiveBars.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import { blockPath, height } from '../links'
	import { useBlocks } from './feed.svelte'
	import { count } from './words'

	const BAR_HEIGHT = 56
	const feed = useBlocks()
	let active = $state<number | string>()

	const items = $derived(
		feed.blocks.map((b) => ({
			id: b.height,
			value: b.txs ?? 0,
			title: `Block ${height(b.height)}${b.txs === undefined ? '' : `, ${count(b.txs)} ${b.txs === 1 ? 'transaction' : 'transactions'}`}`,
			href: blockPath(b.height),
		})),
	)
	/** The block the title bar is about, and the time since the one before it. */
	const shown = $derived.by(() => {
		const blocks = feed.blocks
		const i = active === undefined ? Math.max(blocks.findLastIndex((b) => b.txs !== undefined), 0) : blocks.findIndex((b) => b.height === active)
		const b = blocks[i]
		if (!b) return undefined
		const before = blocks[i - 1]
		return { ...b, took: before && before.height === b.height - 1 ? (b.time - before.time) / 1000 : undefined }
	})
</script>

<Section>
	{#snippet header()}
		<div class="flex h-9 min-w-0 items-center gap-2">
			<h2 class="leading-5 font-medium">Blocks</h2>
			{#if feed.live}<span class="live" title="Live"></span>{/if}
		</div>
	{/snippet}
	{#snippet actions()}
		{#if shown}
			<p class="text-muted-foreground flex min-w-0 items-center text-xs tabular-nums">
				<span class="mr-1 max-w-40 truncate max-md:hidden" title={shown.moniker}>{shown.moniker ?? ''}</span>
				<span class="text-foreground w-[5.5rem] text-right">{height(shown.height)}</span>
				<span class="w-12 text-right">{shown.txs === undefined ? '' : `${count(shown.txs)} ${shown.txs === 1 ? 'tx' : 'txs'}`}</span>
				<span class="w-12 text-right max-sm:hidden">{shown.took === undefined ? '' : `${shown.took.toFixed(1)} s`}</span>
			</p>
		{/if}
	{/snippet}
	{#if feed.error}
		<div class="flex items-center justify-center" style:height="{BAR_HEIGHT}px">
			<LoadError what="the blocks" error={feed.error} onretry={feed.retry} />
		</div>
	{:else}
		<LiveBars {items} label="Blocks as they come" height={BAR_HEIGHT} bind:active />
	{/if}
</Section>
