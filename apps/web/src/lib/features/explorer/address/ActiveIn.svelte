<script lang="ts">
	import TxsIcon from '$lib/icons/file-list-3-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import BarList from '$lib/components/charts/BarList.svelte'
	import { fmtDay } from '$lib/dates'
	import { untrack } from 'svelte'
	import type { ExplorerTx } from '../api'
	import { sentenceFor } from '../describe/registry'
	import { KIND_LABELS, kindCounts } from '../kinds'

	// What an account or a contract is busy with: the kinds of its last transactions (up to 100) as a ranking, with counts.
	// An EVM contract's are all EVM transactions: those are ranked by what each did ("Sell meme coin", "Collect fees").
	// Props: txs (undefined while they load), evm? (an EVM contract), since? (ms: how far back a list read from logs has
	// looked), error?, onretry.
	let { txs, evm = false, since, error = '', onretry }: { txs: ExplorerTx[] | undefined; evm?: boolean; since?: number; error?: string; onretry: () => void } = $props()

	const MAX = 8
	/** What each of an EVM contract's transactions did: a function's name may have to be looked up. */
	let actions = $state.raw<string[]>()
	$effect(() => {
		const list = evm ? txs : undefined
		let live = true
		// untrack: a describer reading app state (the token list) must not make this effect run again.
		if (list) untrack(() => Promise.all(list.map((tx) => sentenceFor(tx)))).then((all) => live && (actions = all.map((s) => s.title)), () => {})
		return () => (live = false)
	})
	const items = $derived.by(() => {
		if (!evm) return kindCounts(txs ?? [], MAX).map((k) => ({ id: k.kind as string, label: KIND_LABELS[k.kind], value: k.count }))
		const counts = new Map<string, number>()
		for (const action of actions ?? []) counts.set(action, (counts.get(action) ?? 0) + 1)
		return [...counts].sort((a, b) => b[1] - a[1]).slice(0, MAX).map(([action, count]) => ({ id: action, label: action, value: count }))
	})
</script>

<Section title="Active in" info={txs ? `The kinds of its last ${txs.length} transactions` : undefined} class="flex flex-col">
	{#if error && !txs}
		<LoadError what="its transactions" {error} {onretry} />
	{:else if !txs || (evm && txs.length && !actions)}
		<div class="flex flex-col gap-2 px-3 py-3" aria-hidden="true">{#each { length: 5 }, i (i)}<span class="skeleton h-5 w-full"></span>{/each}</div>
	{:else if !txs.length}
		<EmptyState title={since ? `None since ${fmtDay(since)}` : 'No transactions'} icon={TxsIcon} />
	{:else}
		<BarList {items} label="Kinds of its transactions" format={(v) => v.toLocaleString('en-US')} total={txs.length} />
	{/if}
</Section>
