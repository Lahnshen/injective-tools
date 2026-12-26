<script lang="ts">
	import CodeIcon from '$lib/icons/code-s-slash-line.svelte'
	import RefreshIcon from '$lib/icons/refresh-line.svelte'
	import { untrack } from 'svelte'
	import type { Abi, Hex } from 'viem'
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import { Button } from '$lib/components/ui/button'
	import { EvmRevert } from '$lib/injective/rpc'
	import { canSendEvm } from '$lib/injective/tx'
	import { connected } from '$lib/wallet/wallet.svelte'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import { contractFunctions, decodeOutputs, encodeCall, revertReason } from './abi'
	import { callMany } from './api'
	import FunctionItem, { type CallState } from './FunctionItem.svelte'

	// The Read or Write view of a contract: its view/pure functions or its state-changing ones, numbered in ABI order.
	// Read calls every function without inputs at once (one JSON-RPC batch; Refresh calls them again). Write needs a
	// wallet that sends EVM transactions. "As proxy": the implementation's ABI, called on the proxy's address.
	// Props: address (the contract called), abi, mode ('read' | 'write'), implementation? (shown above the list when the
	// ABI is a proxy's implementation's), query? (shows only the functions whose name has it; they keep their numbers).
	interface Props {
		address: Hex
		abi: Abi
		mode: 'read' | 'write'
		implementation?: { address: Hex; name: string | null }
		query?: string
	}
	let { address, abi, mode, implementation, query = '' }: Props = $props()

	const items = $derived(contractFunctions(abi, mode))
	// The search only hides rows: the reads without inputs are still all called once.
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase()
		const numbered = items.map((item, i) => ({ item, index: i + 1 }))
		return q ? numbered.filter(({ item }) => item.label.toLowerCase().includes(q)) : numbered
	})
	const auto = $derived(mode === 'read' ? items.filter((i) => !i.fn.inputs.length) : [])

	let results = $state.raw<Record<string, CallState>>({})
	let refreshing = $state(false)
	let attempt = $state(0)

	$effect(() => {
		const list = auto
		const to = address
		void attempt
		if (!list.length) return
		const controller = new AbortController()
		untrack(() => {
			// A refresh keeps the values on screen until the new ones come; the first load shows placeholders.
			if (!Object.keys(results).length) results = Object.fromEntries(list.map((i) => [i.signature, { kind: 'loading' } as CallState]))
			refreshing = true
			void callMany(to, list.map((i) => encodeCall(i.fn, [])), controller.signal)
				.then((outcomes) => {
					results = Object.fromEntries(
						list.map((item, n): [string, CallState] => {
							const outcome = outcomes[n]!
							if ('error' in outcome)
								return [item.signature, { kind: 'error', message: outcome.error instanceof EvmRevert ? revertReason(abi, outcome.error) : outcome.error.message }]
							try {
								return [item.signature, { kind: 'done', outputs: decodeOutputs(item.fn, outcome.data) }]
							} catch {
								return [item.signature, { kind: 'error', message: 'Could not decode the result.' }]
							}
						}),
					)
				})
				.catch((err: unknown) => {
					if (controller.signal.aborted) return
					const message = err instanceof Error ? err.message : 'The request failed.'
					results = Object.fromEntries(list.map((i) => [i.signature, { kind: 'error', message } as CallState]))
				})
				.finally(() => !controller.signal.aborted && (refreshing = false))
		})
		return () => controller.abort()
	})
</script>

<div class="text-muted-foreground flex min-h-8 items-center gap-2 px-3 py-1.5 text-xs">
	<span class="min-w-0 truncate">
		{items.length === 1 ? '1 function' : `${items.length} functions`}
	</span>
	{#if implementation}
		<span class="flex min-w-0 items-center gap-1">
			· <span class="shrink-0">implementation</span>
			<EvmAddressLink address={{ hash: implementation.address, name: implementation.name, is_contract: true }} class="min-w-0" />
		</span>
	{/if}
	{#if auto.length}
		<Button size="xs" variant="ghost" class="text-muted-foreground ml-auto shrink-0" disabled={refreshing} onclick={() => attempt++}>
			<RefreshIcon class={['size-3', refreshing && 'animate-spin']} aria-hidden="true" />Refresh
		</Button>
	{/if}
</div>

{#if mode === 'write' && !connected()}
	<div class="px-3 pb-3">
		<ConnectPrompt what="write to this contract" class="bg-muted/40 border-0 py-4 shadow-none" />
	</div>
{:else if mode === 'write' && !canSendEvm()}
	<div class="px-3 pb-3"><Notice>Writing needs an EVM wallet (MetaMask, Rabby…).</Notice></div>
{/if}

{#if shown.length}
	<ol>
		{#each shown as { item, index } (item.signature)}
			<FunctionItem {item} {index} {address} {abi} {mode} result={results[item.signature]} />
		{/each}
	</ol>
{:else if items.length}
	<EmptyState title="No matching functions" icon={CodeIcon} />
{:else}
	<EmptyState title={mode === 'read' ? 'No read functions' : 'No write functions'} icon={CodeIcon} />
{/if}
