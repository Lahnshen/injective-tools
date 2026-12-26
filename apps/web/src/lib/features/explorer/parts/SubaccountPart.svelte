<script lang="ts">
	import { short } from '$lib/format'
	import { subaccountOwner } from '../describe/lookups'
	import AddressPart from './AddressPart.svelte'

	// An exchange subaccount in a sentence: its owner's address, and which of the owner's subaccounts when not the default
	// one (index 0): a number for the usual small indexes, the hex for the large ones vaults use as nonces.
	// Props: id.
	let { id }: { id: string } = $props()

	const parsed = $derived(subaccountOwner(id))
	const which = $derived.by(() => {
		if (!parsed || parsed.index === 0n) return ''
		return parsed.index < 1_000_000n ? String(parsed.index) : short(`0x${id.trim().slice(-24)}`)
	})
</script>

{#if parsed}
	<span title={id}><AddressPart address={parsed.owner} />{#if which}<span class="text-muted-foreground">{`, account ${which}`}</span>{/if}</span>
{:else}
	<span class="font-mono text-[0.92em]" title={id}>{id}</span>
{/if}
