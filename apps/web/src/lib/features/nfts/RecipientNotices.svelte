<script lang="ts">
	import Check from '$lib/components/Check.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import type { NftRecipient } from './recipient.svelte'

	// Under the recipient of an NFT transfer: that an EVM wallet is needed, the warning to confirm, or that the address
	// couldn't be checked. One at a time.
	// Props: to, evmBlocked (EVM NFTs, and the wallet can't send EVM transactions).
	let { to, evmBlocked }: { to: NftRecipient; evmBlocked: boolean } = $props()
</script>

{#if evmBlocked}
	<Notice tone="warning">Send it from MetaMask, Rabby or another EVM wallet.</Notice>
{:else if to.warning}
	<div class="flex flex-col gap-1.5">
		<Notice tone="warning">{to.warning}</Notice>
		<Check bind:checked={to.understood}>I understand, send it anyway</Check>
	</div>
{:else if to.kind === 'unknown'}
	<Notice>Couldn’t check this address: double-check it before sending.</Notice>
{/if}
