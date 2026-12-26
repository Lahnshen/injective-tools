<script lang="ts">
	import BigStat from '$lib/components/BigStat.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtDay } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtRaw, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { connected, openWalletPicker, wallet } from '$lib/wallet/wallet.svelte'
	import { clockNow } from '../clock.svelte'
	import { fmtRewards, rewardRate, rewardsAt } from '../live'
	import { injNumber, isEarning } from '../math'
	import { perPeriod, stakeRates, yearlyEarnings } from '../projection'
	import { restakePlan } from '../restake'
	import { NOMINAL_APR_HINT, accountChanged, fmtApr, hasPosition, loadMarket, myStakes, refreshAccount, stake, typicalApr, validatorOf } from '../state.svelte'

	// The page's main figures, one box of three cells. With stake: what you have staked, your rewards counting up, what you
	// earn. Without (or not connected): what staking gives: the APR, how much INJ is staked, how long unbonding takes.
	// Props: onstake() (opens the Stake dialog).
	let { onstake }: { onstake: () => void } = $props()

	const account = $derived(stake.account)
	const overview = $derived(stake.overview)
	const price = $derived(tokens.prices[INJ_DENOM])
	const mine = $derived(hasPosition())
	// The account is still being read for the first time: its cells, not the generic ones, are coming.
	const accountPending = $derived(connected() && !account && !stake.accountError)
	const marketPending = $derived(!stake.validators.length && !stake.marketError)

	const stakes = $derived(myStakes())
	const yearly = $derived(yearlyEarnings(stakes))
	const myApr = $derived(stakeRates(stakes).all)
	const periods = $derived(perPeriod(yearly))
	const rate = $derived(rewardRate(stakes))
	const rewards = $derived(account ? rewardsAt({ value: injNumber(account.totalRewards), at: stake.accountAt }, rate, clockNow()) : 0)
	const validatorCount = $derived(account?.delegations.filter((d) => d.amount > 0n).length ?? 0)

	const apr = $derived(typicalApr())
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
	const usd = (inj: number) => (price ? fmtUsd(inj * price) : '–')

	// Restake: the claimed rewards go back to where they came from. Not when rewards are paid to another address: they
	// wouldn't reach this wallet.
	const rewardsHere = $derived(!!account && account.rewardAddress === account.address)
	const balance = $derived(knownBalance(INJ_DENOM))
	const plan = $derived(account && rewardsHere ? restakePlan(account.delegations, (v) => isEarning(validatorOf(v)), balance ?? 0n) : [])

	// The message builders (sdk-ts) load with the first press, not with the page. What's signed is read before the import.
	async function claim() {
		const [delegations, sender] = [account?.delegations, wallet.injectiveAddress]
		if (!delegations || !sender) throw new Error('Connect a wallet first.')
		const { claimMsgs } = await import('../messages')
		return broadcast(claimMsgs(sender, delegations))
	}
	async function restake() {
		const [delegations, steps, sender] = [account?.delegations, plan, wallet.injectiveAddress]
		if (!delegations || !steps.length || !sender) throw new Error('Nothing to restake.')
		const { claimMsgs, delegateMsg } = await import('../messages')
		return broadcast([...claimMsgs(sender, delegations), ...steps.map((s) => delegateMsg(sender, s.validator, s.amount))])
	}
</script>

<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip lg:grid-cols-3">
	{#if connected() && !account && stake.accountError}
		<div class="bg-card lg:col-span-3"><LoadError what="your stake" error={stake.accountError} onretry={refreshAccount} /></div>
	{:else if accountPending || (mine && marketPending)}
		{#each ['Staked', 'Rewards', 'You earn'] as label (label)}
			<BigStat {label}><span class="mb-0.5 block h-8"></span></BigStat>
		{/each}
	{:else if mine && account}
		<BigStat label="Staked" value="{fmtRaw(account.totalStaked, 18, 2)} INJ">
			{#snippet sub()}
				{usd(injNumber(account.totalStaked))} with {validatorCount} validator{validatorCount === 1 ? '' : 's'}
				{#if account.unbondings.length}
					<span class="block text-xs leading-4">{fmtRaw(account.totalUnbonding, 18, 2)} INJ unstaking, next {fmtDay(account.unbondings[0]!.completesAt)}</span>
				{/if}
			{/snippet}
			<Button class="mb-0.5" onclick={onstake}>Stake INJ</Button>
		</BigStat>
		<BigStat
			label="Rewards"
			info="Counted up every second from your stake and its APR, and read from the chain again every minute."
			value="{fmtRewards(rewards)} INJ"
			roll
			title="{toHuman(account.totalRewards, 18)} INJ at the last read"
			sub={usd(rewards)}
		>
			<div class="mb-0.5 flex items-center gap-1">
				<TxButton label="Claim" run={claim} variant="secondary" size="default" disabled={account.totalRewards === 0n} disabledReason="Nothing to claim yet" successTitle="Rewards claimed" onSuccess={accountChanged} />
				{#if plan.length}
					<TxButton label="Restake" run={restake} variant="ghost" size="default" successTitle="Rewards restaked" onSuccess={accountChanged} />
					<InfoTip text="Claims your rewards and stakes them again with the validators they came from, in one transaction." label="About Restake" />
				{/if}
			</div>
		</BigStat>
		<BigStat
			label="You earn"
			info="At today's rate, after your validators' commission. Not guaranteed.{overview?.nominal ? ` ${NOMINAL_APR_HINT}` : ''}"
			value="{fmtAmount(yearly, 2)} INJ"
			sub="{usd(yearly)} a year{myApr !== undefined ? `, ${fmtApr(myApr)} APR` : ''}"
		>
			<!-- Without their unit where there's little room: a figure cut short would be another figure. -->
			<dl class="@container grid grid-cols-3 gap-3">
				{#each [['A day', periods.day], ['A week', periods.week], ['A month', periods.month]] as const as [what, value] (what)}
					<div class="min-w-0">
						<dt class="text-muted-foreground text-xs leading-4">{what}</dt>
						<dd class="truncate leading-5 tabular-nums" title="{value} INJ">{value < 1 ? fmtSmall(value) : fmtAmount(value, 2)} <span class="text-muted-foreground text-xs @max-[21rem]:hidden">INJ</span></dd>
					</div>
				{/each}
			</dl>
		</BigStat>
	{:else if !overview && stake.marketError}
		<div class="bg-card lg:col-span-3"><LoadError what="the staking figures" error={stake.marketError} onretry={() => void loadMarket(true)} /></div>
	{:else}
		<BigStat
			label="APR"
			info="What a year of staking pays with a validator charging the typical commission. Each validator's own APR is in the table.{overview?.nominal ? ` ${NOMINAL_APR_HINT}` : ''}"
			value={apr === undefined ? undefined : fmtApr(apr)}
			sub="After the typical commission"
		>
			{#if connected()}<Button class="mb-0.5" onclick={onstake}>Stake INJ</Button>{:else}<Button class="mb-0.5" onclick={openWalletPicker}>Connect wallet</Button>{/if}
		</BigStat>
		<BigStat label="INJ staked" value={overview && `${compact.format(injNumber(BigInt(overview.bondedTokens)))} INJ`} sub={overview && `${fmtPct(overview.bondedRatio, 0)} of all INJ`}>
			{#if overview}<Meter value={overview.bondedRatio} label="Share of all INJ staked" class="mb-0.5" />{/if}
		</BigStat>
		<BigStat label="Unstaking" info="Unstaked INJ comes back to your wallet after this wait, and earns nothing during it." value={overview && `${overview.unbondingDays} days`} sub="No rewards meanwhile" />
	{/if}
</div>
