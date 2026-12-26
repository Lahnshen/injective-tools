<script lang="ts">
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { sumUsd } from '../math'
	import { MAX_CLAIMS_PER_TX } from '../contract'
	import { claimed } from '../state.svelte'
	import type { AccountRound } from '../types'

	// Past rounds with rewards waiting, each with its share of the basket, and one button that claims them: one claim
	// per round in a single tx (up to MAX_CLAIMS_PER_TX, oldest first; the rest on the next press).
	// Props: rounds (claimable, any order).
	let { rounds }: { rounds: AccountRound[] } = $props()

	const ICONS = 5
	const sorted = $derived([...rounds].sort((a, b) => a.contractRoundId - b.contractRoundId))
	const batch = $derived(sorted.slice(0, MAX_CLAIMS_PER_TX).map((r) => r.contractRoundId))
	const total = $derived(sumUsd(sorted.flatMap((r) => r.earned)))

	// The rounds the last press sent: the list may change (a refresh) while the wallet is open.
	let sent: number[] = []

	// The message builder (sdk-ts) loads with the first press, not with the page.
	async function run() {
		const sender = wallet.injectiveAddress
		if (!sender) throw new Error('Connect a wallet first.')
		sent = batch
		const { claimMsgs } = await import('../claim-msgs')
		return broadcast(claimMsgs(sender, sent))
	}

	const byValue = (round: AccountRound) => [...round.earned].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
</script>

<Section title="Rewards to claim">
	{#snippet actions()}
		{#if total !== undefined}
			<span class="text-muted-foreground inline-flex items-center gap-1 text-xs tabular-nums">
				≈ {fmtUsd(total)}
				<InfoTip label="About these values" text="At today's prices. One transaction claims up to {MAX_CLAIMS_PER_TX} rounds." />
			</span>
		{/if}
		<TxButton
			label={sorted.length > MAX_CLAIMS_PER_TX ? `Claim ${MAX_CLAIMS_PER_TX} oldest` : sorted.length > 1 ? 'Claim all' : 'Claim'}
			{run}
			successTitle="Rewards claimed"
			onSuccess={() => claimed(sent)}
			size="sm"
			class="h-7 text-xs"
		/>
	{/snippet}
	<ul>
		{#each sorted as round (round.contractRoundId)}
			{@const coins = byValue(round)}
			<li class="flex items-center gap-3 border-b px-3 py-2 last:border-0">
				<div class="min-w-0 leading-4">
					<p class="font-medium">Round {round.contractRoundId}</p>
					<p class="text-muted-foreground text-xs tabular-nums">Committed {fmtRaw(round.deposited, INJ_DECIMALS)} INJ</p>
				</div>
				<div class="ml-auto flex items-center gap-2">
					<span class="flex -space-x-1" title={coins.map((c) => `${fmtRaw(c.amount, tokenOf(c.denom).decimals)} ${tokenOf(c.denom).symbol}`).join('\n')}>
						{#each coins.slice(0, ICONS) as coin (coin.denom)}
							<TokenIcon token={coin.denom} size="sm" class="ring-background ring-2" />
						{/each}
					</span>
					{#if coins.length > ICONS}<span class="text-muted-foreground text-xs">+{coins.length - ICONS}</span>{/if}
					<span class="w-20 text-right tabular-nums">{fmtUsd(sumUsd(round.earned))}</span>
				</div>
			</li>
		{/each}
	</ul>
</Section>
