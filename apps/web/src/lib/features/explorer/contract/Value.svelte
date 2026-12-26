<script lang="ts">
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import type { Shown } from './abi'

	// A decoded value (abi.ts formatValue): an address as an explorer link, a number exact with separators, hex and JSON
	// in mono; long values wrap anywhere rather than widen the page.
	// Props: shown.
	let { shown }: { shown: Shown } = $props()
</script>

{#if shown.kind === 'address'}
	<EvmAddressLink address={shown.value} class="inline-block max-w-full align-bottom" />
{:else if shown.kind === 'number'}
	<span class="tabular-nums [overflow-wrap:anywhere]">{shown.text}</span>
{:else if shown.kind === 'text'}
	<span class="whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.text || '""'}</span>
{:else}
	<span class="font-mono text-xs [overflow-wrap:anywhere]">{shown.text}</span>
{/if}
