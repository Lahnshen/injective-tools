<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import CodeBlock from '../CodeBlock.svelte'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import type { BsToken } from '../evm'
	import { signaturesOf } from '../signatures'
	import { namedLogs, unnamedTopics } from '../tx/evm-logs'
	import type { BsLog } from './log-types'
	import ParamValue from './ParamValue.svelte'

	// An EVM transaction's event logs: per log the contract that emitted it, the event decoded
	// (`Transfer(address indexed from, …)`) with its parameters, and the raw topics and data on demand. The events nobody
	// decoded are named from the signature database when the list opens, all in one request; one whose parameters can't
	// be placed shows its signature above its topics and data, one nobody knows its topics and data only.
	// Props: logs, tokens (token contracts by lowercase address: an amount parameter of a token's event gets a hint in
	// its units).
	let { logs: given, tokens }: { logs: BsLog[]; tokens: Map<string, BsToken> } = $props()

	let named = $state.raw<{ from: BsLog[]; logs: BsLog[] }>()
	$effect(() => {
		const from = given
		const topics = unnamedTopics(from)
		if (!topics.length) return
		let live = true
		signaturesOf({ events: topics }).then(
			(names) => live && (named = { from, logs: namedLogs(from, names.events) }),
			() => {},
		)
		return () => (live = false)
	})
	const logs = $derived(named?.from === given ? named.logs : given)

	/** A log's topics and data, as text. */
	const rawText = (log: BsLog) =>
		[...log.topics.flatMap((t, i) => (t === null ? [] : [`topic ${i}  ${t}`])), `data     ${log.data === '0x' ? '(none)' : log.data}`].join('\n')

	/** The logs shown raw, by index. */
	let raw = $state<Record<number, boolean>>({})
</script>

{#each logs as log, n (log.index)}
	{@const decoded = raw[log.index] ? null : log.decoded}
	<div class={['flex flex-col gap-1.5 px-3 py-3', n && 'border-t']}>
		<div class="flex min-h-6 min-w-0 items-center gap-2">
			<span class="text-muted-foreground shrink-0 text-xs tabular-nums">#{log.index}</span>
			<EvmAddressLink address={log.address} />
			{#if log.decoded}
				<Button variant="ghost" size="xs" class="-mr-2 ml-auto" aria-pressed={!!raw[log.index]} onclick={() => (raw[log.index] = !raw[log.index])}>
					{raw[log.index] ? 'Decoded' : 'Raw'}
				</Button>
			{/if}
		</div>
		{#if decoded}
			{@const open = decoded.method_call.indexOf('(')}
			<p class="font-mono text-xs leading-5 [overflow-wrap:anywhere]">
				<span class="font-medium">{decoded.method_call.slice(0, open)}</span><span class="text-muted-foreground">{decoded.method_call.slice(open)}</span>
			</p>
			{#if decoded.parameters.length}
				<!-- Their types are in the signature above. -->
				<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 leading-5 sm:grid-cols-[8rem_minmax(0,1fr)]">
					{#each decoded.parameters as p, i (i)}
						<dt class="text-muted-foreground truncate" title="{p.name} ({p.type})">{p.name || `#${i}`}</dt>
						<dd class="min-w-0"><ParamValue param={p} token={tokens.get(log.address.hash.toLowerCase())} /></dd>
					{/each}
				</dl>
			{/if}
		{:else}
			{#if log.signature}
				{@const open = log.signature.indexOf('(')}
				<p class="font-mono text-xs leading-5 [overflow-wrap:anywhere]">
					<span class="font-medium">{log.signature.slice(0, open)}</span><span class="text-muted-foreground">{log.signature.slice(open)}</span>
				</p>
			{/if}
			<CodeBlock text={rawText(log)} label="log" class="max-h-60 break-all" />
		{/if}
	</div>
{/each}
