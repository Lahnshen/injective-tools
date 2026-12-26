<script lang="ts" module>
	/** A token this page just made. */
	export type Made = { denom: string; symbol: string; name: string; logo: string; supply: bigint; decimals: number; fixed: boolean; txHash: string }
</script>

<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import { Button } from '$lib/components/ui/button'
	import Erc20Modal from '$lib/features/portfolio/components/Erc20Modal.svelte'
	import CheckIcon from '$lib/icons/checkbox-circle-line.svelte'
	import { txUrl } from '$lib/injective/config'
	import { resetDraft } from '../draft.svelte'
	import TokenFace from './TokenFace.svelte'

	// In the form's place once the token is made: its card and what to do next.
	// Props: token (Made), onagain() (back to an empty form).
	let { token, onagain }: { token: Made; onagain: () => void } = $props()

	let erc20 = $state(false)

	function again() {
		resetDraft()
		onagain()
	}
</script>

<div class="mx-auto w-full max-w-[27rem]">
	<Card bodyClass="flex flex-col gap-3 pt-2.5">
		<p class="settle flex items-center gap-2 font-medium">
			<CheckIcon class="text-success size-4 shrink-0" aria-hidden="true" />
			{token.symbol} is on Injective
		</p>
		<TokenFace denom={token.denom} symbol={token.symbol} name={token.name} logo={token.logo} supply={token.supply} decimals={token.decimals} fixed={token.fixed} />
		<Button href="/multisend" size="lg" class="w-full">Send to many</Button>
		<!-- Side by side when both fit. -->
		<div class="@container">
			<div class="grid gap-2 @[24rem]:grid-cols-2">
				<Button variant="outline" onclick={() => (erc20 = true)}>Give it an ERC-20 address</Button>
				<Button variant="outline" href={txUrl(token.txHash)}>View in explorer</Button>
			</div>
		</div>
		<Button variant="ghost" class="-my-1.5 w-full" onclick={again}>Create another</Button>
	</Card>
</div>

<Erc20Modal bind:open={erc20} denom={token.denom} />
