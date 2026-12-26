<script lang="ts">
	// What the chain is busy with: its latest transactions by kind, in plain words, most first. The rows glide as the
	// numbers change, and fill the box when it's taller than they are.
	// Props: live (the latest /stats/live answer), error + onretry.
	import BarList from '$lib/components/charts/BarList.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import type { Live } from './types'
	import { KIND_WORDS, count } from './words'

	let { live, error, onretry }: { live: Live | undefined; error: string; onretry: () => void } = $props()

	const ROWS = 6
	const total = (mix: Live['mix']) => mix.reduce((sum, m) => sum + m.count, 0)
	/** The largest kinds; when there are more than rows, the last one is all the others. */
	const items = $derived.by(() => {
		let mix = live?.mix ?? []
		if (mix.length > ROWS) {
			const named = mix.filter((m) => m.kind !== 'other').slice(0, ROWS - 1)
			mix = [...named, { kind: 'other', count: total(mix) - total(named) }]
		}
		return mix.map((m) => ({ id: m.kind, label: KIND_WORDS[m.kind], value: m.count }))
	})
	const info = $derived(
		live ? `Over the last ${count(live.seen.txs)} transactions, ${count(live.seen.seconds)} seconds of the chain, by what each one’s first message does.` : undefined,
	)
</script>

<Section title="What it’s busy with" {info} class="flex flex-1 flex-col">
	{#if live}
		<BarList {items} label="Transactions by kind" format={count} total={live.seen.txs} />
	{:else if error}
		<LoadError what="the transactions" {error} {onretry} class="flex-1 justify-center" />
	{:else}
		<ul class="flex flex-1 flex-col py-1" aria-hidden="true">
			{#each { length: ROWS }, i (i)}
				<li class="flex min-h-7 flex-1 items-center justify-between px-3"><span class="skeleton h-3 w-24"></span><span class="skeleton h-3 w-16"></span></li>
			{/each}
		</ul>
	{/if}
</Section>
