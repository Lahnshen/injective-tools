<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Basket from '$lib/features/buyback/components/Basket.svelte'
	import Claims from '$lib/features/buyback/components/Claims.svelte'
	import CommitDialog from '$lib/features/buyback/components/CommitDialog.svelte'
	import JoinCard from '$lib/features/buyback/components/JoinCard.svelte'
	import PastRounds from '$lib/features/buyback/components/PastRounds.svelte'
	import Round from '$lib/features/buyback/components/Round.svelte'
	import { CommitFlow } from '$lib/features/buyback/commit.svelte'
	import { phaseAt } from '$lib/features/buyback/math'
	import { buyback, loadAccount, loadHistory, loadRound, start } from '$lib/features/buyback/state.svelte'
	import { fmtExactTime } from '$lib/dates'
	import { connected, wallet } from '$lib/wallet/wallet.svelte'

	// /buyback: Injective's Community BuyBack. The current round's state in the bar and its figures under it (time first);
	// its basket on the left, the connected account's panel on the right (can it join, the commit form, rewards to claim;
	// above the basket on a phone), then the past rounds: their charts and table.
	// A commit's steps run in a dialog that lives here, so it stays open with the result after the commit turns the card
	// into "committed".
	$effect(() => start())

	const round = $derived(buyback.round)
	const account = $derived(connected() ? buyback.account : undefined)
	const claimable = $derived(account?.history.filter((r) => r.claimable) ?? [])

	// The round's state, from the page's clock, so it flips when a window opens or closes; the exact moment in its title.
	const roundState = $derived.by(() => {
		if (!round) return undefined
		const phase = phaseAt(round, buyback.now)
		if (phase === 'upcoming') return { text: 'Upcoming', title: `Commits open ${fmtExactTime(round.commitStart)}`, tone: 'neutral' as const }
		if (phase === 'open') return { text: 'Open', title: `Commits close ${fmtExactTime(round.commitEnd)}`, tone: 'success' as const }
		if (phase === 'closed') return { text: 'Closed', title: `Auction ends ${fmtExactTime(round.auctionEnd)}`, tone: 'warning' as const }
		return { text: 'Settled', title: fmtExactTime(round.auctionEnd), tone: 'neutral' as const }
	})

	let flow = $state<CommitFlow>()
	let dialogOpen = $state(false)

	function commit(amount: bigint) {
		const address = wallet.injectiveAddress
		if (!address || !round || flow?.running) return
		flow = new CommitFlow(address, account?.contractRoundId ?? round.contractRoundId, amount)
		dialogOpen = true
		void flow.run()
	}
</script>

<svelte:head><title>Community BuyBack · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title="Community BuyBack" subtitle={round ? `Round ${round.contractRoundId}` : undefined}>
		{#snippet actions()}
			<InfoTip
				label="About the Community BuyBack"
				text="Each month, people commit INJ that Injective bids in its burn auction, where it is burned. Everyone who committed then shares the auction's basket of tokens, in proportion to their INJ."
			/>
			{#if roundState}<Badge tone={roundState.tone} title={roundState.title}>{roundState.text}</Badge>{/if}
		{/snippet}
	</PageHeader>

	<div class="flex flex-col gap-3">
		{#if round || !buyback.roundError}<Round {round} now={buyback.now} history={buyback.history} />{/if}

		<div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
			{#if !round && buyback.roundError}
				<div class="surface"><LoadError what="the round" error={buyback.roundError} onretry={() => void loadRound()} /></div>
			{:else}
				<Basket {round} />
			{/if}

			<!-- On a phone the card comes first: whether you can join matters more than the basket's list. -->
			<div class="flex flex-col gap-3 max-lg:order-first">
				<JoinCard
					{account}
					{round}
					now={buyback.now}
					error={buyback.accountError}
					onretry={() => void loadAccount()}
					busy={!!flow?.running}
					oncommit={commit}
				/>
				{#if claimable.length}<Claims rounds={claimable} />{/if}
			</div>
		</div>

		<!-- Without the account's own rounds (not loaded, or failed) the table leaves out the "you" column. -->
		<PastRounds
			history={buyback.history}
			error={buyback.historyError}
			mine={account?.historyError ? undefined : account?.history}
			burned={round?.totalBurnedAllTime}
			onretry={() => void loadHistory()}
		/>
	</div>
</div>

<CommitDialog bind:open={dialogOpen} {flow} />
