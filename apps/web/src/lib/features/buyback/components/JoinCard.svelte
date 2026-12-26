<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Skeleton from '$lib/components/Skeleton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtDay, fmtDayTime } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import TimeIcon from '$lib/icons/time-line.svelte'
	import type { Component } from 'svelte'
	import type { SVGAttributes } from 'svelte/elements'
	import { connected, openWalletPicker } from '$lib/wallet/wallet.svelte'
	import { basketShareUsd, fraction, phaseAt } from '../math'
	import type { BuybackAccount, BuybackRound, JoinBlock } from '../types'
	import CommitForm from './CommitForm.svelte'

	// The connected account and the current round, in one card: whether it can join, the commit form when it can, or
	// the one thing missing with its button. For anyone not on the whitelist, one line about the next round's stake
	// rule, with this wallet's check against it behind an Info tooltip. The phase comes from the page's clock, so the
	// card follows a window that opens or closes before the next refresh; while the API's answer is from the other side
	// of that moment, it says it's checking.
	// Props: account (undefined while loading or without a wallet), round, now (ms, ticking), error (load error),
	// onretry, busy (a commit is running), oncommit(amount).
	interface Props {
		account: BuybackAccount | undefined
		round: BuybackRound | undefined
		now: number
		error: string
		onretry: () => void
		busy: boolean
		oncommit: (amount: bigint) => void
	}
	let { account, round, now, error, onretry, busy, oncommit }: Props = $props()

	const TITLES: Record<JoinBlock, string> = {
		not_started: 'Not open yet',
		round_closed: 'Commits are closed',
		already_joined: 'Already committed',
		blacklisted: 'Excluded from this round',
		not_whitelisted: 'Not on this round’s whitelist',
		round_full: 'This round is full',
	}
	const DISCLAIMER =
		'Injective picks the whitelist off-chain for each round, by a random draw among wallets that qualify. This follows the stake rule Injective One publishes: an indication, not a guarantee.'

	const phase = $derived(round ? phaseAt(round, now) : account?.roundPhase)
	const deposit = $derived(account ? BigInt(account.deposit) : 0n)
	const share = $derived(round ? fraction(deposit, BigInt(round.totalCommitted)) : 0)
	const shareNowUsd = $derived(round ? basketShareUsd(round, deposit) : undefined)
	const thisRound = $derived(account?.history.find((r) => r.contractRoundId === account.contractRoundId))
	const campaign = $derived(account?.nextRound.campaign ?? null)
	const check = $derived(account?.nextRound.stakeCheck ?? null)
	// The account's verdict is from before the window opened or closed (a new one is on its way).
	const checking = $derived(!!account && !!phase && account.roundPhase !== phase)
	const canCommit = $derived(!!account && !!round && !checking && phase === 'open' && account.canJoin)

	/** The wallet's stake against the latest campaign, in one sentence for the tooltip. */
	const checkText = $derived.by(() => {
		if (!campaign) return ''
		if (!check) return account?.nextRound.stakeCheckError ? `Couldn’t check your stake: ${account.nextRound.stakeCheckError}` : ''
		const window = `${fmtDay(check.from)} – ${fmtDay(check.to)}`
		if (check.walletClass === 'too_new') return 'Your wallet is too new for the latest campaign.'
		if (check.result === 'passed') return `Your wallet met it: at least ${fmtAmount(check.minimumStaked ?? check.required)} INJ staked ${window}.`
		if (check.result === 'failed')
			return `Your wallet didn’t: below ${fmtAmount(check.required)} INJ${check.firstViolation ? ` from ${fmtDay(check.firstViolation)}` : ''}${check.minimumStaked !== undefined ? ` (lowest ${fmtAmount(check.minimumStaked)})` : ''}.`
		return 'Your stake for the whole window can’t be confirmed yet.'
	})
	/** Staking more is the one thing missing (the check didn't pass, or couldn't say). */
	const needsStake = $derived(!check || check.result !== 'passed')
</script>

<!-- What the card says: one line, with at most one short muted line under it; beside them, an icon for the verdict (you
     can join, not yet, or not this round). -->
{#snippet verdict(title: string, body?: string, icon?: Component<SVGAttributes<SVGSVGElement>>, tone = '')}
	<div class="flex items-center gap-3">
		{#if icon}<IconTile {icon} class={tone} />{/if}
		<div class="min-w-0">
			<p class={['leading-5 font-medium', tone]}>{title}</p>
			{#if body}<p class="text-muted-foreground mt-0.5 text-xs leading-4">{body}</p>{/if}
		</div>
	</div>
{/snippet}

<Card>
	{#if !connected()}
		<div class="flex flex-col gap-3">
			{@render verdict('Connect a wallet to see if you can join')}
			<Button size="lg" class="w-full text-[13px]" onclick={openWalletPicker}>Connect wallet</Button>
		</div>
	{:else if !account && error}
		<LoadError class="min-h-0 p-0" what="your BuyBack status" {error} {onretry} />
	{:else if !account}
		<Skeleton rows={3} height={16} />
	{:else}
		{@const id = account.contractRoundId}
		<div class="flex flex-col gap-3">
			{#if account.joined}
				{@const committed = `You committed ${fmtRaw(account.deposit, INJ_DECIMALS)} INJ`}
				{#if phase === 'settled'}
					{@render verdict(
						committed,
						thisRound?.claimable ? 'Claim your share under Rewards to claim.' : thisRound?.claimed.length ? 'You claimed your share.' : 'Your share is claimable here in a few minutes.',
						CheckIcon,
					)}
				{:else}
					{@render verdict(committed, `${fmtPct(share, 2)} of the round${phase === 'open' ? ' so far' : ''}${shareNowUsd !== undefined ? ` · ≈ ${fmtUsd(shareNowUsd)} today` : ''}`, CheckIcon)}
				{/if}
			{:else if checking}
				<div class="text-muted-foreground flex h-5 items-center gap-2 text-xs"><Spinner class="size-3.5" />Checking round {id} for this address…</div>
			{:else if phase === 'upcoming'}
				{@render verdict(
					account.whitelisted ? 'You’re on the whitelist' : 'Not on the whitelist yet',
					account.whitelisted
						? `Commit up to ${round ? fmtRaw(round.walletCap, INJ_DECIMALS) : '…'} INJ from ${round ? fmtDayTime(round.commitStart) : 'the opening'}.`
						: /black/i.test(account.status)
							? 'This address is excluded from this round.'
							: 'Injective adds addresses before it opens.',
					/black/i.test(account.status) ? CloseIcon : TimeIcon,
				)}
			{:else if phase === 'closed' || phase === 'settled'}
				{@render verdict(TITLES.round_closed, `You didn’t commit to round ${id}.`, CloseIcon)}
			{:else if canCommit && round}
				{@render verdict('You can join', `${account.whitelisted ? 'On the whitelist' : 'An open seat is free'} · up to ${fmtRaw(account.maxCommit, INJ_DECIMALS)} INJ`, CheckIcon, 'text-success')}
				<CommitForm {account} {round} {busy} {oncommit} />
			{:else}
				{@render verdict(account.reason ? TITLES[account.reason.code] : 'Not eligible this round', account.reason?.code === 'round_full' && account.whitelisted ? 'You are on its whitelist.' : undefined,
					account.reason?.code === 'not_started' ? TimeIcon : CloseIcon,
				)}
			{/if}

			{#if account.historyError}
				<LoadError class="-mx-3 border-t pt-2.5 pb-0" what="your past rounds" error={account.historyError} {onretry} />
			{/if}

			<!-- The next round: the rule in one line (this wallet's check in the tooltip), and staking when that's what's missing. -->
			{#if !account.whitelisted && !account.joined}
				<div class="-mx-3 flex flex-col items-stretch gap-2.5 border-t px-3 pt-2.5">
					<p class="text-muted-foreground text-xs leading-4">
						{#if campaign}
							Next round: {fmtAmount(campaign.requiredStakeOld)} INJ staked for {campaign.stakeWindowDays} days
						{:else}
							Next round: Injective picks active stakers
						{/if}
						<InfoTip
							label="How the whitelist is picked"
							text={campaign
								? `Injective's latest whitelist campaign asked for INJ staked without a break for ${campaign.stakeWindowDays} days, until ${fmtDay(campaign.deadline)}: at least ${fmtAmount(campaign.requiredStakeOld)} INJ, or ${fmtAmount(campaign.requiredStakeNew)} INJ for wallets new in that window. ${checkText} ${DISCLAIMER}`
								: DISCLAIMER}
						/>
					</p>
					{#if needsStake}<Button href="/stake" variant="outline" size="sm">Stake INJ</Button>{/if}
				</div>
			{/if}
		</div>
	{/if}
</Card>
