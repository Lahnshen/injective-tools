<script lang="ts">
	// The latest blocks, one 36px line each: its height (the row opens it), its proposer, its transactions over a thin bar
	// (its share of the fullest on screen), its age. New ones come in at the top as the socket brings them, while the last
	// slides out under the box's edge; the list holds still while the pointer or the focus is on it.
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { ms } from '$lib/motion'
	import { clock } from '../clock.svelte'
	import { ROW_LINK, blockPath, height } from '../links'
	import type { LiveBlock } from './block-list'
	import { useBlocks } from './feed.svelte'
	import { count } from './words'

	const ROWS = 10
	const feed = useBlocks()
	const time = clock()

	let held = $state<LiveBlock[]>()
	/** One more than fits: it's out of sight, so the row above it slides away rather than vanish. */
	const latest = $derived(feed.blocks.slice(-ROWS - 1).reverse())
	// Held rows keep their places but still take the counts that come in.
	const byHeight = $derived(new Map(feed.blocks.map((b) => [b.height, b])))
	const rows = $derived(held ? held.map((b) => byHeight.get(b.height) ?? b) : latest)
	const fullest = $derived(Math.max(1, ...rows.slice(0, ROWS).map((b) => b.txs ?? 0)))

	const hold = () => (held ??= latest)
	const release = (event?: FocusEvent) => {
		if (event && (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return
		held = undefined
	}
</script>

<Section title="Latest blocks">
	{#if feed.error}
		<LoadError what="the blocks" error={feed.error} onretry={feed.retry} class="h-[360px]" />
	{:else}
		<ul role="presentation" class="steady h-[360px] overflow-clip" onpointerenter={hold} onpointerleave={() => release()} onfocusin={hold} onfocusout={release}>
			{#if rows.length}
				{#each rows as b, i (b.height)}
					<li inert={i >= ROWS} class="hover:bg-foreground/[0.04] relative flex h-9 items-center gap-3 border-t px-3 first:border-0" animate:flip={{ duration: ms(200) }} in:fade={{ duration: ms(200) }}>
						<a href={blockPath(b.height)} class={[ROW_LINK, 'w-[5.75rem] shrink-0 tabular-nums']}>{height(b.height)}</a>
						<span class="text-muted-foreground min-w-0 flex-1 truncate" title={b.moniker}>{b.moniker ?? ''}</span>
						<span class="relative flex h-5 w-14 shrink-0 items-center justify-end">
							<!-- A new block's count comes a second after it: an empty place until then, not a shimmer on every new row. -->
							{#if b.txs !== undefined}
								<span class="bg-foreground/[0.07] absolute inset-y-0 right-0 rounded-sm transition-[width] duration-200 ease-out" style:width="{(b.txs / fullest) * 100}%" aria-hidden="true"></span>
								<span class="relative pr-1 tabular-nums" title="{count(b.txs)} transactions">{count(b.txs)}</span>
							{/if}
						</span>
						<span class="text-muted-foreground w-8 shrink-0 text-right text-xs tabular-nums" title={fmtExactTime(b.time)}>{fmtAge(b.time, time.now)}</span>
					</li>
				{/each}
			{:else}
				{#each { length: ROWS }, i (i)}
					<li class="flex h-9 items-center gap-3 border-t px-3 first:border-0" aria-hidden="true">
						<span class="skeleton h-3 w-20"></span>
						<span class="flex-1"><span class="skeleton block h-3 w-24"></span></span>
						<span class="skeleton h-3 w-8"></span>
						<span class="skeleton h-3 w-6"></span>
					</li>
				{/each}
			{/if}
		</ul>
	{/if}
</Section>
