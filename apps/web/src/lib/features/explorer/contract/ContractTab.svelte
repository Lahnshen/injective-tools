<script lang="ts">
	import { untrack } from 'svelte'
	import type { Hex } from 'viem'
	import Badge from '$lib/components/Badge.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import Skeleton from '$lib/components/Skeleton.svelte'
	import { contractFunctions } from './abi'
	import { loadContract, type ContractData } from './api'
	import CodeView from './CodeView.svelte'
	import Functions from './Functions.svelte'

	// An EVM contract's Contract tab on its address page: verified source and settings, or what its bytecode says (Code),
	// its view functions (Read) and its state-changing ones (Write), and for a proxy the same against its
	// implementation's ABI. Without a verified ABI, Read and Write work with ERC-20's or ERC-721's when the bytecode has
	// their functions. The views'
	// switch on a line of its own, with the functions' search (Read, Write) or whether the source is verified (Code).
	// Inside the address page's tabs box: no box of its own. Props: address (the contract, 0x…).
	let { address }: { address: Hex } = $props()

	type View = 'code' | 'read' | 'write' | 'readProxy' | 'writeProxy'
	type Status = { kind: 'loading' } | { kind: 'ready'; data: ContractData } | { kind: 'error'; message: string }

	let status = $state.raw<Status>({ kind: 'loading' })
	let view = $state<View>('code')
	/** The functions' search, by name. */
	let query = $state('')
	let attempt = $state(0)

	$effect(() => {
		const current = address
		void attempt
		const controller = new AbortController()
		untrack(() => {
			status = { kind: 'loading' }
			view = 'code'
			loadContract(current, controller.signal).then(
				(data) => (status = { kind: 'ready', data }),
				(err: unknown) => {
					if (!controller.signal.aborted) status = { kind: 'error', message: err instanceof Error ? err.message : 'The request failed.' }
				},
			)
		})
		return () => controller.abort()
	})

	const data = $derived(status.kind === 'ready' ? status.data : undefined)
	const implAbi = $derived(data?.implementation?.abi)
	// Without a verified ABI, a token standard's when the bytecode has all its functions: Read and Write on the contract
	// itself, a proxy's too.
	const ownAbi = $derived(data?.contract.is_verified && data.contract.abi?.length ? data.contract.abi : implAbi ? undefined : data?.guessed?.abi)
	/** The views this contract has: Read/Write only with an ABI that has such functions. */
	const options = $derived.by(() => {
		const list: { value: View; label: string }[] = [{ value: 'code', label: 'Code' }]
		if (ownAbi && contractFunctions(ownAbi, 'read').length) list.push({ value: 'read', label: 'Read' })
		if (ownAbi && contractFunctions(ownAbi, 'write').length) list.push({ value: 'write', label: 'Write' })
		if (implAbi && contractFunctions(implAbi, 'read').length) list.push({ value: 'readProxy', label: 'Read as proxy' })
		if (implAbi && contractFunctions(implAbi, 'write').length) list.push({ value: 'writeProxy', label: 'Write as proxy' })
		return list
	})
</script>

{#if status.kind === 'loading'}
	<div class="p-3"><Skeleton rows={5} height={20} /></div>
{:else if status.kind === 'error'}
	<LoadError what="the contract" error={status.message} onretry={() => attempt++} />
{:else}
	{@const ready = status.data}
	<!-- An unverified contract says so in the Code view itself. -->
	{#if options.length > 1 || ready.contract.is_verified}
		<div class="flex items-center gap-3 border-b px-3 py-2">
			{#if options.length > 1}
				<!-- Scrolls sideways on a phone rather than wrap: five views don't fit in 360px. -->
				<div class="fade-x min-w-0 overflow-x-auto [scrollbar-width:none]">
					<SegmentedTabs size="sm" label="Contract view" {options} bind:value={view} class="w-max auto-cols-max" />
				</div>
			{/if}
			{#if view !== 'code'}
				<SearchField size="sm" placeholder="Search functions" bind:value={query} class="ml-auto w-48 shrink-0 max-sm:w-32" />
			{:else if ready.contract.is_verified}<Badge tone="success" class="ml-auto">Verified</Badge>{/if}
		</div>
	{/if}
	{#key view}
		{#if view === 'code'}
			<CodeView {address} data={ready} />
		{:else if view === 'read' && ownAbi}
			<Functions {address} abi={ownAbi} mode="read" {query} />
		{:else if view === 'write' && ownAbi}
			<Functions {address} abi={ownAbi} mode="write" {query} />
		{:else if view === 'readProxy' && implAbi && ready.implementation}
			<Functions {address} abi={implAbi} mode="read" implementation={ready.implementation} {query} />
		{:else if view === 'writeProxy' && implAbi && ready.implementation}
			<Functions {address} abi={implAbi} mode="write" implementation={ready.implementation} {query} />
		{/if}
	{/key}
{/if}
