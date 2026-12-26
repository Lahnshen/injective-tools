<script lang="ts">
	import { Radio, RadioGroup } from '@ui-sdk/svelte/radio'
	import Card from '$lib/components/Card.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtDayTime } from '$lib/dates'
	import { fmtRaw, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { clock } from '$lib/features/explorer/clock.svelte'
	import { loadStakeAccount } from '$lib/features/stake/account'
	import type { StakeAccount } from '$lib/features/stake/types'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { votingPowerOf } from '../account'
	import { fetchVoteOf } from '../api'
	import { VOTE, VOTE_OPTIONS } from '../status'
	import type { Proposal, Vote, VoteOption } from '../types'
	import VoteValidators from './VoteValidators.svelte'
	import VoteWord from './VoteWord.svelte'

	// "Your vote" on a proposal in its voting period: your voting power (INJ staked with bonded validators), your vote
	// if you voted, the four options as tiles and one button, then how your validators voted. Without a wallet the button
	// connects one. The page shows it only while voting.
	// Props: proposal, onchange?() (a vote was cast: reload the proposal).
	let { proposal, onchange }: { proposal: Proposal; onchange?: () => void } = $props()

	// Primitives, so a reloaded proposal object with the same id doesn't reload everything below.
	const id = $derived(proposal.id)
	const address = $derived(wallet.injectiveAddress)
	const time = clock()

	/** Undefined while loading (or unknown), null when there is none. */
	let vote = $state<Vote | null>()
	let account = $state<StakeAccount>()
	let accountFailed = $state(false)
	let choice = $state<VoteOption | null>(null)

	const power = $derived(account ? votingPowerOf(account) : undefined)
	const ends = $derived(proposal.votingEndTime ? Date.parse(proposal.votingEndTime) : undefined)
	// The chain ends voting at the first block past the end time; until the page reloads the proposal, its status still
	// says voting, and a vote sent then would fail.
	const over = $derived(ends !== undefined && time.now >= ends)
	const reason = $derived(over ? 'Voting has ended' : power === 0n ? 'No INJ staked' : !choice ? 'Pick an option' : undefined)

	// The account's position and current vote; cleared when the account or the proposal changes.
	$effect(() => {
		const [voter, proposalId] = [address, id]
		account = undefined
		accountFailed = false
		vote = undefined
		choice = null
		if (!voter) return
		const ctrl = new AbortController()
		loadStakeAccount(voter).then(
			(a) => !ctrl.signal.aborted && (account = a),
			() => !ctrl.signal.aborted && (accountFailed = true),
		)
		fetchVoteOf(proposalId, voter, { signal: ctrl.signal }).then(
			(v) => !ctrl.signal.aborted && (vote = v ?? null),
			() => {},
		)
		return () => ctrl.abort()
	})

	// The message builders (sdk-ts) load with the first press, not with the page. The voter and option are read before
	// that await, so what is signed is what the screen showed when the button was pressed.
	async function send() {
		const [voter, option, proposalId] = [wallet.injectiveAddress, choice, id]
		if (!option || !voter) throw new Error('Pick an option first.')
		const { voteMsg } = await import('../msgs')
		return broadcast(voteMsg(voter, proposalId, option))
	}

	async function voted() {
		choice = null
		const voter = address
		if (voter) vote = await fetchVoteOf(id, voter).then((v) => (voter === address ? (v ?? null) : vote), () => vote)
		onchange?.()
	}

</script>

{#snippet powerLine()}
	{#if power !== undefined}
		<span class="text-muted-foreground inline-flex items-center gap-1 text-xs tabular-nums" title={`${toHuman(power, INJ_DECIMALS)} INJ`}>
			{fmtRaw(power, INJ_DECIMALS)} INJ
			<InfoTip text="Your voting power: INJ staked with active validators. What you have staked when voting ends is what counts." label="About voting power" />
		</span>
	{:else if address && !accountFailed}
		<span class="skeleton h-3.5 w-20 rounded-sm"></span>
	{/if}
{/snippet}

<Card title="Your vote" actions={powerLine}>
	{#if vote}
		<p class="mb-3 leading-5">
			You voted <VoteWord {vote} />{#if ends && !over}<span class="text-muted-foreground text-xs">, can change until {fmtDayTime(ends)}</span>{/if}
		</p>
	{/if}

	<RadioGroup aria-label="Vote option" bind:value={choice} class="grid grid-cols-2 gap-1.5" disabled={over}>
		{#each VOTE_OPTIONS as option (option)}
			<Radio value={option}>
				{#snippet render({ props, state })}
					<button
						{...props}
						class={[
							// text-foreground, border-0: ui-sdk's own radio style would colour and outline the tile like a radio dot.
							'tile text-foreground focus-visible:ring-ring flex h-9 w-full min-w-0 items-center justify-start gap-2 border-0 px-3 text-left text-[13px] inset-ring transition-[background-color,box-shadow] outline-none focus-visible:ring-2 disabled:opacity-50',
							state.checked ? 'inset-ring-ring' : 'hover:bg-raised/60 inset-ring-transparent',
						]}
					>
						<span class={['size-2 shrink-0 rounded-full', state.checked ? VOTE[option].bar : 'bg-foreground/15']} aria-hidden="true"></span>
						<span class="truncate">{VOTE[option].label}</span>
					</button>
				{/snippet}
			</Radio>
		{/each}
	</RadioGroup>

	<TxButton
		class="mt-3"
		label={choice ? `Vote ${VOTE[choice].label}` : 'Vote'}
		run={send}
		disabled={!!reason}
		disabledReason={reason}
		successTitle="Vote cast"
		onSuccess={voted}
	/>
	{#if power === 0n && !over}
		<p class="text-muted-foreground mt-2 text-center text-xs">
			Votes count staked INJ. <a href="/stake" class="text-foreground font-medium hover:underline">Stake INJ</a>
		</p>
	{/if}

	{#if account && !over}<VoteValidators proposalId={id} {account} />{/if}
</Card>
