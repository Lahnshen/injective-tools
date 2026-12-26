<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import { fitsFlow, flowGraph, netChanges, type Coin, type Move } from '../flow'
	import Changes from './Changes.svelte'
	import FlowGraph from './FlowGraph.svelte'
	import TransferRows from './TransferRows.svelte'

	// What moved in a transaction, in three tabs: Flow (a drawing, while it stays small: 8 addresses, 14 edges; not on a
	// phone), Changes (each address's net change: first and chosen when there's no drawing) and Transfers (the moves one by
	// one). Nothing when nothing moved.
	// Props: moves, signers, fee?, key (makes the two forms of an address one, in the form the page shows).
	interface Props {
		moves: Move[]
		signers: string[]
		fee?: { payer: string; coins: Coin[] }
		key: (address: string) => string
	}
	let { moves, signers, fee, key }: Props = $props()

	const room = new MediaQuery('(min-width: 40rem)')
	const own = $derived(signers.map(key))
	const keyed = $derived(moves.map((m) => ({ ...m, from: m.from && key(m.from), to: m.to && key(m.to) })))
	const graph = $derived(flowGraph(keyed, { root: own[0] }))
	const drawn = $derived(room.current && fitsFlow(graph))
	const nets = $derived(netChanges(keyed, { signers: own, worth: usdValue }))
	const options = $derived([
		...(drawn ? [{ value: 'flow', label: 'Flow' }] : []),
		{ value: 'changes', label: 'Changes', count: nets.length },
		{ value: 'transfers', label: 'Transfers', count: moves.length },
	])
	let chosen = $state<string>()
	const tab = $derived(options.some((o) => o.value === chosen) ? chosen! : options[0].value)
	const payer = $derived(fee && { ...fee, payer: key(fee.payer) })
</script>

{#snippet header()}
	<SegmentedTabs size="text" label="What moved" {options} value={tab} onchange={(v) => (chosen = v)} />
{/snippet}

{#if moves.length}
	<Section {header}>
		{#if tab === 'flow'}
			<div class="py-2"><FlowGraph {graph} signers={own} /></div>
		{:else if tab === 'changes'}
			<Changes {nets} signers={own} fee={payer} />
		{:else}
			<TransferRows moves={keyed} />
		{/if}
	</Section>
{/if}
