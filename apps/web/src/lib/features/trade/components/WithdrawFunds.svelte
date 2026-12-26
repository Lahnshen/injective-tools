<script lang="ts">
	import TxButton from '$lib/components/TxButton.svelte'
	import { broadcast } from '$lib/injective/tx'
	import type { Holding } from '$lib/portfolio/types'
	import { wallet } from '$lib/wallet/wallet.svelte'

	// Takes the money that lies free in the connected account's trading accounts back to its wallet, in one transaction.
	// Props: holdings (the portfolio's "Trading accounts"), ondone, class?.
	let { holdings, ondone, class: className = '' }: { holdings: Holding[]; ondone: () => void; class?: string } = $props()

	async function withdraw() {
		const { withdrawMsgs } = await import('../withdraw-msgs')
		return broadcast(withdrawMsgs(wallet.injectiveAddress!, holdings))
	}
</script>

<TxButton label="Withdraw" run={withdraw} successTitle="Withdrawn to your wallet" onSuccess={ondone} variant="outline" size="xs" class={className} />
