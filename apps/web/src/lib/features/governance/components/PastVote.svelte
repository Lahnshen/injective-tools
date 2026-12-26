<script lang="ts">
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { pastVoteOf } from '../account'
	import type { Proposal, Vote } from '../types'
	import VoteWord from './VoteWord.svelte'

	// "You voted Yes" under an ended proposal's results, from the account's transaction history (the chain deletes votes
	// when voting ends). Nothing without a wallet, while it loads, when the account didn't vote, or when the history
	// can't be read. Props: proposal.
	let { proposal }: { proposal: Proposal } = $props()

	const id = $derived(proposal.id)
	const votingStartTime = $derived(proposal.votingStartTime)
	const votingEndTime = $derived(proposal.votingEndTime)
	const address = $derived(wallet.injectiveAddress)

	let vote = $state<Vote | null>()

	$effect(() => {
		vote = undefined
		if (!address) return
		const ctrl = new AbortController()
		pastVoteOf({ id, votingStartTime, votingEndTime }, address, ctrl.signal).then(
			(v) => !ctrl.signal.aborted && (vote = v),
			() => {},
		)
		return () => ctrl.abort()
	})
</script>

{#if vote}
	<p class="border-t px-3 py-2 leading-5">You voted <VoteWord {vote} /></p>
{/if}
