<script lang="ts">
	import InfoTip from '$lib/components/InfoTip.svelte'
	import { short } from '$lib/format'
	import type { StakeAccount } from '$lib/features/stake/types'
	import { validatorAccount } from '../account'
	import { fetchVoteOf } from '../api'
	import type { Vote } from '../types'
	import VoteWord from './VoteWord.svelte'

	// How the validators you delegate to voted (largest stake first, at most 5), while voting is open.
	// Props: proposalId, account (the connected account's staking position).
	let { proposalId, account }: { proposalId: number; account: StakeAccount } = $props()

	const MAX = 5

	const delegations = $derived(account.delegations.filter((d) => d.amount > 0n).sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0)))
	const shown = $derived(delegations.slice(0, MAX))
	const nameOf = (operator: string) => account.validators[operator]?.moniker ?? short(operator, 14, 6)

	/** By operator address: the vote, null when it hasn't voted, 'error' when it couldn't be read; absent while loading. */
	let votes = $state<Record<string, Vote | null | 'error'>>({})

	$effect(() => {
		const id = proposalId
		const operators = shown.map((d) => d.validator)
		const ctrl = new AbortController()
		votes = {}
		// Only ever called once a request settles, so the effect doesn't depend on `votes` itself.
		const settle = (operator: string, vote: Vote | null | 'error') => {
			if (!ctrl.signal.aborted) votes = { ...votes, [operator]: vote }
		}
		for (const operator of operators) {
			const voter = validatorAccount(operator)
			const load = voter ? fetchVoteOf(id, voter, { signal: ctrl.signal }) : Promise.reject(new Error('Not a validator address.'))
			load.then(
				(vote) => settle(operator, vote ?? null),
				() => settle(operator, 'error'),
			)
		}
		return () => ctrl.abort()
	})
</script>

{#if shown.length}
	<div class="-mx-3 mt-3 flex flex-col border-t px-3 pt-3">
		<div class="text-muted-foreground mb-1 flex items-center gap-1 text-xs leading-4">
			Your validators
			<InfoTip text="If you don't vote, your stake counts with your validator's vote. Your own vote replaces it." />
		</div>
		<ul class="flex flex-col">
			{#each shown as d (d.validator)}
				{@const vote = votes[d.validator]}
				<li class="flex h-7 items-center gap-3">
					<span class="min-w-0 flex-1 truncate" title={nameOf(d.validator)}>{nameOf(d.validator)}</span>
					{#if vote === undefined}
						<span class="skeleton h-3.5 w-12 rounded-sm"></span>
					{:else if vote === 'error'}
						<span class="text-muted-foreground text-xs">Unknown</span>
					{:else if vote}
						<VoteWord {vote} class="text-xs" />
					{:else}
						<span class="text-muted-foreground text-xs">Not voted</span>
					{/if}
				</li>
			{/each}
		</ul>
		{#if delegations.length > MAX}
			<p class="text-muted-foreground text-xs leading-4">+{delegations.length - MAX} more</p>
		{/if}
	</div>
{/if}
