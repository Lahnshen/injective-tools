<script lang="ts">
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import { fmtRaw, toHuman } from '$lib/format'
	import { network } from '../network.svelte'

	// The send's main token, and what the wallet has of it.
	// Props: value (denom), disabled (a send has started: no picking, no balance), onchange(denom).
	let { value, disabled, onchange }: { value: string; disabled: boolean; onchange: (denom: string) => void } = $props()

	const token = $derived(network.tokenOf(value))
	const balance = $derived(network.balanceOf(value))
</script>

<div class="flex min-w-0 items-center gap-2.5">
	<TokenSelect {value} tokens={network.testnet ? network.list : undefined} held={network.testnet ? network.held : undefined} label="Token" {disabled} {onchange} />
	{#if !disabled && network.known}
		<span class="text-muted-foreground truncate text-xs tabular-nums" title={`${toHuman(balance, token.decimals)} ${token.symbol}`}>Balance {fmtRaw(balance, token.decimals)}</span>
	{/if}
</div>
