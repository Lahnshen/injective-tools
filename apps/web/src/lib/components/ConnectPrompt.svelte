<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import WalletIcon from '$lib/icons/wallet-3-line.svelte'
	import { openWalletPicker } from '$lib/wallet/wallet.svelte'
	import EmptyState from './EmptyState.svelte'

	// Asks to connect a wallet, where an account is needed: "Connect a wallet to see your portfolio".
	// Props: what (the rest of the sentence, e.g. "see your portfolio"), class?.
	let { what, class: className = '' }: { what: string; class?: string } = $props()
</script>

<EmptyState icon={WalletIcon} title="Connect a wallet to {what}" class={className}>
	{#snippet action()}<Button size="sm" onclick={openWalletPicker}>Connect wallet</Button>{/snippet}
</EmptyState>
