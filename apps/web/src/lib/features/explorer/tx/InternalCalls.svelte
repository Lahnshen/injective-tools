<script lang="ts">
	import ArrowRightIcon from '$lib/icons/arrow-right-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import More from '$lib/components/More.svelte'
	import { fmtRaw, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import type { TraceCall } from '../evm'

	// The calls an EVM transaction's contracts made (the node's trace, its own call left out), in the order they ran,
	// indented by depth: type, from → to, the INJ sent; a failed call marked with its error; calls that only read are
	// muted. Props: calls (flat, with their depth).
	let { calls }: { calls: { call: TraceCall; depth: number }[] } = $props()

	const FIRST = 50
	let count = $state(FIRST)
	const reading = (t: string) => t === 'STATICCALL'
</script>

{#each calls.slice(0, count) as { call, depth }, i (i)}
	{@const value = call.value ? BigInt(call.value) : 0n}
	<div class={['flex h-9 min-w-0 items-center gap-3 border-b px-3 last:border-0', reading(call.type) && 'text-muted-foreground']}>
		<span class="w-28 shrink-0 font-mono text-[11px] max-sm:w-20" style:padding-left="{Math.min(depth - 1, 6) * 8}px">{call.type.toLowerCase()}</span>
		<span class="flex min-w-0 flex-1 items-center gap-1.5">
			<EvmAddressLink address={call.from} class="max-w-[40%]" />
			<ArrowRightIcon class="text-muted-foreground size-3.5 shrink-0" aria-label="to" />
			{#if call.to}<EvmAddressLink address={call.to} class="max-w-[40%]" />{/if}
			{#if call.error}<Badge tone="destructive" title={call.error}>Failed</Badge>{/if}
		</span>
		<span class="shrink-0 text-right tabular-nums" title={value ? `${toHuman(value, INJ_DECIMALS)} INJ` : undefined}>{value ? `${fmtRaw(value, INJ_DECIMALS)} INJ` : ''}</span>
	</div>
{/each}
{#if calls.length > count}<More label="Show all {calls.length.toLocaleString('en-US')}" onclick={() => (count = calls.length)} />{/if}
