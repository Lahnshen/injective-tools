<script lang="ts">
	// Liquid staking with Hydro (hINJ, yINJ), the Stake page's "Liquid staking" view, in the Validators view's frame: three
	// cells (what you hold, what it earns, the price), then the form beside the projection at the token's APR and your
	// withdrawals. hINJ's unclaimed rewards and their token are in the form's details. Contracts and queries: ./hydro.ts,
	// messages: ./hydro-msgs.ts (docs/research/hydro.md §1).
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { Radio, RadioGroup } from '@ui-sdk/svelte/radio'
	import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/svelte/select'
	import { onMount } from 'svelte'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import BigStat from '$lib/components/BigStat.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import Widget from '$lib/components/Widget.svelte'
	import { apiGet } from '$lib/api'
	import Projection from '$lib/features/stake/components/Projection.svelte'
	import { progress } from '$lib/features/stake/projection'
	import { loadMarket, stake } from '$lib/features/stake/state.svelte'
	import { fmtDay, fmtExactTime, fmtLeft } from '$lib/dates'
	import { fmtAmount, fmtPct, fmtRaw, fmtSmall, fmtUsd, toBase, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { afterTx } from '$lib/poll'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import {
		HDRO_DENOM,
		HINJ_BANK_DENOM,
		HINJ_DENOM,
		HYDRO,
		LST_DECIMALS,
		YINJ_DENOM,
		bankBalance,
		cw20Balance,
		hdroBaseUnits,
		hinjRewards,
		hinjState,
		injToYinj,
		lsdApr,
		unlockEstimate,
		withdrawals,
		yinjState,
		yinjToInj,
		type HinjRewards,
		type LsdState,
		type Product,
		type RewardType,
		type Withdrawal,
	} from './hydro'

	// Only the HDRO figure is used: the INJ APRs come from the chain (lsdApr), Hydro's API overstates them.
	type Apr = { hinjHdroApr: number }

	// Rates move with every compound and withdrawals unlock by the clock: read both again while the page is in view.
	const REFRESH_MS = 2 * 60_000
	/** An unstake's whole wait: its batch runs within ~3 days, then 21 days of unbonding. */
	const WAIT_DAYS = 24

	const PRODUCTS = {
		hinj: { symbol: 'hINJ', denom: HINJ_DENOM, pays: 'Rewards paid out' },
		yinj: { symbol: 'yINJ', denom: YINJ_DENOM, pays: 'Grows in price' },
	} as const
	const REWARD_TOKENS: { value: RewardType; label: string }[] = [
		{ value: 'native', label: 'INJ' },
		{ value: 'token', label: 'HDRO' },
	]

	let product = $state<Product>('hinj')
	let mode = $state<'stake' | 'unstake'>('stake')
	let amount = $state('')
	/** What a first stake sets the hINJ rewards to. */
	let rewardChoice = $state<RewardType>('native')

	// Protocol data (no wallet needed).
	let apr = $state<Apr>()
	let aprFailed = $state(false)
	let states = $state<Partial<Record<Product, LsdState>>>({})
	let stateError = $state(false)

	// The connected account's data.
	let hinjBalance = $state<bigint>()
	let hinjBankBalance = $state(0n)
	let rewards = $state<HinjRewards>()
	let pending = $state<Withdrawal[]>()
	let userError = $state(false)

	const address = $derived(wallet.injectiveAddress)
	const meta = $derived(PRODUCTS[product])
	const lsd = $derived(states[product])
	/**
	 * hINJ rewards are paid in one token for the whole account. It's picked in the form with the first stake; from then
	 * on it's switched in the details of your holding, and staking more leaves it alone.
	 */
	const firstStake = $derived(!address || rewards?.bonded === 0n)
	const paidIn = $derived<RewardType>(firstStake ? rewardChoice : (rewards?.rewardType ?? 'native'))

	async function loadProtocol() {
		const [h, y, a] = await Promise.allSettled([hinjState(), yinjState(), apiGet<Apr>('/lend/hydro/apr')])
		states = { hinj: h.status === 'fulfilled' ? h.value : states.hinj, yinj: y.status === 'fulfilled' ? y.value : states.yinj }
		if (a.status === 'fulfilled') apr = a.value
		aprFailed = a.status === 'rejected'
		stateError = h.status === 'rejected' || y.status === 'rejected'
	}

	async function loadUser(owner: string) {
		try {
			const [cw20, bank, r, h, y] = await Promise.all([
				cw20Balance(HYDRO.hinj, owner),
				bankBalance(owner, HINJ_BANK_DENOM),
				hinjRewards(owner),
				withdrawals('hinj', owner),
				withdrawals('yinj', owner),
			])
			if (owner !== wallet.injectiveAddress) return // the account changed meanwhile
			hinjBalance = cw20
			hinjBankBalance = bank
			// Someone who had hINJ before and has none now is offered what they picked then.
			if (!rewards) rewardChoice = r.rewardType
			rewards = r
			pending = [...h, ...y].sort((a, b) => a.unlockAt - b.unlockAt)
			userError = false
		} catch {
			if (owner === wallet.injectiveAddress) userError = true
		}
	}

	onMount(() => {
		void loadProtocol()
		void loadMarket() // the network APR and Core ONE's commission, for the INJ APRs
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') reload()
		}, REFRESH_MS)
		return () => clearInterval(timer)
	})

	$effect(() => {
		hinjBalance = rewards = pending = undefined
		hinjBankBalance = 0n
		userError = false
		if (address) void loadUser(address)
	})

	/** Every REFRESH_MS, and after a transaction: the account's positions and the protocol's figures. */
	function reload() {
		void loadProtocol()
		if (address) void loadUser(address)
	}
	const changed = () => void afterTx(reload)

	function pick(next: Product) {
		product = next
		amount = ''
	}

	// --- The form ---

	const injBalance = $derived(knownBalance(INJ_DENOM))
	const spendableInj = $derived(spendable(INJ_DENOM, injBalance))
	const holding = (p: Product) => (p === 'hinj' ? hinjBalance : knownBalance(YINJ_DENOM))
	const lstBalance = $derived(holding(product))
	const inputBalance = $derived(mode === 'stake' ? spendableInj : lstBalance)
	const inputDenom = $derived(mode === 'stake' ? INJ_DENOM : meta.denom)
	const raw = $derived(toBase(amount, INJ_DECIMALS) ?? 0n)

	/** What the user gets: hINJ 1:1, yINJ at the rate, INJ back at the rate when unstaking yINJ. */
	const received = $derived.by(() => {
		if (raw === 0n) return 0n
		if (product === 'hinj') return raw
		if (!lsd) return undefined
		return mode === 'stake' ? injToYinj(raw, lsd) : yinjToInj(raw, lsd)
	})
	const receivedDenom = $derived(mode === 'stake' ? meta.denom : INJ_DENOM)

	/** INJ value of an amount: it's INJ, hINJ (1:1) or yINJ (at the rate). */
	const injWorth = (value: bigint | undefined, denom: string) =>
		value === undefined ? undefined : denom === YINJ_DENOM ? (states.yinj ? yinjToInj(value, states.yinj) : undefined) : value
	const usdOfInj = (value: bigint | undefined) => (value === undefined ? undefined : usdValue(INJ_DENOM, value))

	const problem = $derived.by(() => {
		if (raw === 0n) return 'Enter an amount'
		if (inputBalance !== undefined && raw > inputBalance) return `Not enough ${mode === 'stake' ? 'INJ' : meta.symbol}`
		if (mode === 'unstake' && inputBalance === undefined) return 'Loading your balance…'
		if (product === 'yinj' && !lsd) return 'Loading the rate…'
		// Staking before it's known whether this is the first time would leave the choice out, or change one made earlier.
		if (product === 'hinj' && mode === 'stake' && address && !rewards && !userError) return 'Loading your rewards…'
	})

	// The message builders (sdk-ts) load with the first press, not with the page.
	const hydroMsgs = () => import('./hydro-msgs')

	async function run() {
		// What's signed is read before the import: the token, side and amount on screen when the button was pressed.
		const [which, side, value, rewardType, sender] = [product, mode, raw, firstStake ? rewardChoice : undefined, address]
		if (!sender) throw new Error('Connect a wallet first.')
		const { hinjStakeMsgs, hinjUnstakeMsgs, yinjStakeMsgs, yinjUnstakeMsgs } = await hydroMsgs()
		const msgs =
			which === 'hinj'
				? side === 'stake'
					? hinjStakeMsgs(sender, value, rewardType)
					: hinjUnstakeMsgs(sender, value)
				: side === 'stake'
					? yinjStakeMsgs(sender, value)
					: yinjUnstakeMsgs(sender, value)
		return broadcast(msgs)
	}

	function done() {
		amount = ''
		changed()
	}

	// --- What's shown ---

	const commission = $derived(stake.validators.find((v) => v.operatorAddress === HYDRO.validator)?.commission)
	/** A token's APR: in INJ from the chain; in HDRO (hINJ only) Hydro's own figure. */
	function aprOf(p: Product, reward: RewardType): number | undefined {
		if (p === 'hinj' && reward === 'token') return apr?.hinjHdroApr
		const state = states[p]
		return stake.overview && state && commission !== undefined ? lsdApr(p, stake.overview.apr, commission, state) : undefined
	}
	/** Whether an APR that's still undefined is coming, or won't (a source failed: it shows '–'). */
	const aprPending = (p: Product, reward: RewardType) =>
		p === 'hinj' && reward === 'token' ? !apr && !aprFailed : !stake.marketError && !stateError && (!stake.overview || !states[p] || stake.validators.length === 0)
	const rewardOf = (p: Product) => (p === 'hinj' ? paidIn : 'native')
	const chosenApr = $derived(aprOf(product, rewardOf(product)))
	const rateOf = (state: LsdState | undefined) => (state && state.totalSupply > 0n ? Number(((state.totalBonded + state.compound) * 1_000_000n) / state.totalSupply) / 1e6 : undefined)
	const rate = $derived(rateOf(lsd))
	const unlockAt = $derived(lsd ? unlockEstimate(lsd) : undefined)
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
	const price = $derived(tokens.prices[INJ_DENOM])

	// What you hold, in INJ: hINJ 1:1 (the CW20 and its bank form), yINJ at its rate.
	const heldHinj = $derived((hinjBalance ?? 0n) + hinjBankBalance)
	const heldYinj = $derived(knownBalance(YINJ_DENOM) ?? 0n)
	const heldInj = $derived(heldHinj + (states.yinj ? yinjToInj(heldYinj, states.yinj) : 0n))
	const holds = $derived(heldHinj > 0n || heldYinj > 0n)
	const injNum = (value: bigint) => Number(toHuman(value, INJ_DECIMALS))
	/** What a year earns on what you hold, each token at its own APR, in INJ. */
	const yearly = $derived(
		injNum(heldHinj) * (aprOf('hinj', rewardOf('hinj')) ?? 0) + (states.yinj ? injNum(yinjToInj(heldYinj, states.yinj)) : 0) * (aprOf('yinj', 'native') ?? 0),
	)
	const userLoading = $derived(!!address && pending === undefined && !userError)

	const ready = $derived(pending?.filter((w) => w.ready) ?? [])
	const readyTotal = $derived(ready.reduce((sum, w) => sum + w.amount, 0n))

	const rewardSymbol = $derived(rewards?.rewardType === 'token' ? 'HDRO' : 'INJ')
	const rewardUsd = $derived(
		!rewards || rewards.pending === 0n ? undefined : rewards.rewardType === 'token' ? usdValue(HDRO_DENOM, hdroBaseUnits(rewards.pending)) : usdValue(INJ_DENOM, rewards.pending),
	)
	const otherRewardType = $derived<RewardType>(rewards?.rewardType === 'token' ? 'native' : 'token')
	const hasRewards = $derived(!!rewards && (rewards.bonded > 0n || rewards.pending > 0n))
	const unstakeHint = $derived(
		`Unstakes join a batch that runs every ~3 days, then wait 21 days: 21 to 24 days in all. Claim the INJ here once it unlocks.${product === 'yinj' ? ' The INJ owed is fixed at today’s rate.' : ''}`,
	)
	const small = 'h-7 px-2.5 text-xs'
	const line = 'border-b last:border-b-0'
</script>

{#snippet figuresFailed()}<LoadError what="Hydro’s figures" onretry={() => void loadProtocol()} class="-mx-3" />{/snippet}
{#snippet rateFailed()}<LoadError what="the rate" onretry={() => void loadProtocol()} class="-mx-3" />{/snippet}

<div class="flex flex-col gap-3">
	<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip lg:grid-cols-3">
		{#if address && userError}
			<div class="bg-card lg:col-span-3"><LoadError what="your Hydro positions" onretry={() => address && void loadUser(address)} /></div>
		{:else}
			{#if userLoading}
				<BigStat label="Your {meta.symbol}" />
			{:else if holds}
				<!-- Both: what they're worth in INJ is the figure, and what they are the line under it. -->
				{@const both = heldHinj > 0n && heldYinj > 0n}
				{@const [amount, symbol] = both ? [heldInj, 'INJ'] : heldHinj > 0n ? [heldHinj, 'hINJ'] : [heldYinj, 'yINJ']}
				<BigStat label="Your {both ? 'hINJ and yINJ' : symbol}" value="{fmtRaw(amount, LST_DECIMALS, 2)} {symbol}" title="{toHuman(amount, LST_DECIMALS)} {symbol}">
					{#snippet sub()}
						{both ? `${fmtRaw(heldHinj, LST_DECIMALS, 2)} hINJ and ${fmtRaw(heldYinj, LST_DECIMALS, 2)} yINJ` : `${fmtRaw(heldInj, INJ_DECIMALS, 2)} INJ`}<span class="ml-1.5">{fmtUsd(usdOfInj(heldInj))}</span>
					{/snippet}
				</BigStat>
			{:else}
				<BigStat label="Staked as {meta.symbol}" value={lsd && `${compact.format(injNum(lsd.totalBonded))} INJ`} sub="By all its holders" body={!lsd && stateError ? figuresFailed : undefined} />
			{/if}
			<BigStat
				label="Earning"
				info={rewardOf(product) === 'token' ? 'Hydro’s estimate for hINJ rewards paid in HDRO.' : `The network's staking APR, after the 5% commission of Hydro's validator and Hydro's ${lsd ? fmtPct(lsd.feeRate, 0) : '15%'} fee. It changes with the network.`}
				value={chosenApr === undefined && aprPending(product, rewardOf(product)) ? undefined : `${rewardOf(product) === 'token' && chosenApr !== undefined ? '≈' : ''}${fmtPct(chosenApr)}`}
			>
				{#snippet sub()}
					{#if holds && yearly > 0}About {fmtAmount(yearly, 2)} INJ a year{#if price}<span class="ml-1.5">{fmtUsd(yearly * price)}</span>{/if}
					{:else}{meta.symbol} APR, after fees{/if}
				{/snippet}
			</BigStat>
			{#if product === 'hinj'}
				<BigStat label="Price of 1 hINJ" info="One hINJ is always worth one staked INJ. Its rewards are paid out to you, in INJ or HDRO." value="1 INJ" sub="Always 1 to 1: rewards are paid out" />
			{:else}
				<BigStat
					label="Price of 1 yINJ"
					info="One yINJ is worth more INJ over time: Hydro restakes its rewards, so its price grows instead of paying out."
					value={rate ? `${rate.toFixed(4)} INJ` : undefined}
					sub="Grows as rewards are restaked"
					body={!rate && stateError ? rateFailed : undefined}
				/>
			{/if}
		{/if}
	</div>

	<!-- On the thirds of the figures above, once a third is wide enough for the form. -->
	<div class="grid gap-3 lg:grid-cols-[24rem_1fr] lg:items-start xl:grid-cols-3 xl:[&>:last-child]:col-span-2">
		<Widget>
			<RadioGroup aria-label="Liquid staking token" value={product} onValueChange={(v) => v && pick(v as Product)} class="grid grid-cols-2 gap-1">
				{#each ['hinj', 'yinj'] as const as p (p)}
					{@const pApr = aprOf(p, rewardOf(p))}
					<Radio value={p}>
						{#snippet render({ props, state })}
							<button
								{...props}
								class={[
									// text-foreground, border-0: ui-sdk's own radio style would colour and outline the tile like a radio dot.
									'tile text-foreground flex h-full w-full min-w-0 flex-col items-stretch gap-1.5 border-0 px-3 pt-3 pb-2.5 text-left inset-ring transition-[background-color,box-shadow] duration-100 outline-none focus-visible:ring-2 focus-visible:ring-ring',
									state.checked ? 'inset-ring-ring' : 'hover:bg-raised/60 inset-ring-transparent',
								]}
							>
								<span class="flex items-center gap-2">
									<TokenIcon token={PRODUCTS[p].denom} class="size-5" />
									<span class="min-w-0 flex-1 truncate font-medium">{PRODUCTS[p].symbol}</span>
									<span class="shrink-0 tabular-nums" title={rewardOf(p) === 'token' ? 'Hydro’s estimate for rewards in HDRO' : undefined}>
										{#if pApr === undefined && aprPending(p, rewardOf(p))}<span class="skeleton inline-block h-3.5 w-10 align-middle"></span>{:else}{rewardOf(p) === 'token' && pApr !== undefined ? '≈' : ''}{fmtPct(pApr)}{/if}
										<span class="text-muted-foreground text-xs">APR</span>
									</span>
								</span>
								<span class="text-muted-foreground truncate text-xs leading-4">{PRODUCTS[p].pays}</span>
							</button>
						{/snippet}
					</Radio>
				{/each}
			</RadioGroup>

			<SegmentedTabs
				label="Stake or unstake"
				bind:value={mode}
				onchange={() => (amount = '')}
				options={[
					{ value: 'stake', label: 'Stake' },
					{ value: 'unstake', label: 'Unstake' },
				]}
			/>

			<AmountInput
				label={mode === 'stake' ? 'You stake' : 'You unstake'}
				bind:amount
				denom={inputDenom}
				decimals={INJ_DECIMALS}
				balance={mode === 'stake' ? injBalance : lstBalance}
				max={mode === 'stake' ? spendableInj : undefined}
				note={mode === 'stake' ? GAS_NOTE : undefined}
				tokenSelect={false}
				usd={raw > 0n ? usdOfInj(injWorth(raw, inputDenom)) : undefined}
			/>
			<AmountInput
				label="You receive"
				amount={received ? fmtRaw(received, LST_DECIMALS, 6) : ''}
				denom={receivedDenom}
				decimals={LST_DECIMALS}
				readonly
				tokenSelect={false}
				usd={received ? usdOfInj(injWorth(received, receivedDenom)) : undefined}
			/>

			{#if mode === 'unstake' && product === 'hinj' && hinjBankBalance > 0n}
				<Notice tone="warning">
					{fmtRaw(hinjBankBalance, LST_DECIMALS)} hINJ is a bank token Hydro can’t unstake: swap it.
					<InfoTip text="It's hINJ through the CW20 adapter. Swap it, or convert it back to CW20 hINJ first, to unstake it here." label="About bank-token hINJ" />
				</Notice>
			{/if}

			<TxButton
				label={mode === 'stake' ? `Stake for ${meta.symbol}` : `Unstake ${meta.symbol}`}
				successTitle={mode === 'stake' ? 'Staked' : 'Unstake requested'}
				{run}
				disabled={!!problem}
				disabledReason={problem}
				onSuccess={done}
			/>

			<div class="flex flex-col gap-2 px-3 py-2">
				<dl class="rows">
					<div>
						<dt>
							Fee <InfoTip text={lsd ? `Hydro's share of the staking rewards. ${compact.format(injNum(lsd.totalBonded))} INJ is staked as ${meta.symbol}.` : "Hydro's share of the staking rewards."} label="About the fee" />
						</dt>
						<dd>{#if lsd}{fmtPct(lsd.feeRate, 0)} of rewards{:else if stateError}–{:else}<span class="skeleton inline-block h-3 w-16 align-middle"></span>{/if}</dd>
					</div>
					{#if mode === 'unstake'}
						<div>
							<dt>You get it back <InfoTip text={unstakeHint} label="How unstaking works" /></dt>
							<dd>{unlockAt ? `Around ${fmtDay(unlockAt)}` : 'In 21 to 24 days'}</dd>
						</div>
					{:else if product === 'hinj' && firstStake}
						<div>
							<dt>Rewards paid in</dt>
							<!-- The trigger pads itself: -mr-1.5 puts its text on the right edge of the values above. -->
							<dd class="-my-1 -mr-1.5">
								<Select
									items={REWARD_TOKENS}
									value={rewardChoice}
									onValueChange={(next) => {
										if (next === 'native' || next === 'token') rewardChoice = next
									}}
								>
									<SelectTrigger
										aria-label="Rewards paid in"
										class="hover:bg-foreground/[0.04] focus-visible:ring-ring flex h-6 w-auto min-w-0 items-center justify-end gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs font-normal outline-none focus-visible:ring-2"
									>
										<SelectValue />
										<ChevronDownIcon class="text-muted-foreground size-3.5" aria-hidden="true" />
									</SelectTrigger>
									<SelectContent sideOffset={4} align="end" class="overlay min-w-40 overflow-hidden p-0">
										<SelectList class="p-1">
											{#each REWARD_TOKENS as item (item.value)}
												<SelectItem value={item.value} label={item.label} class="data-highlighted:bg-muted flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none">
													<span class="flex-1">{item.label}</span>
													<span class="text-muted-foreground text-xs tabular-nums">{item.value === 'token' && apr ? '≈' : ''}{fmtPct(aprOf('hinj', item.value))}</span>
													<SelectItemIndicator class="w-3.5 shrink-0"><CheckIcon class="size-3.5" aria-hidden="true" /></SelectItemIndicator>
												</SelectItem>
											{/each}
										</SelectList>
									</SelectContent>
								</Select>
							</dd>
						</div>
					{/if}
					<!-- Your hINJ: its unclaimed rewards and the token they're paid in, quietly here. -->
					{#if product === 'hinj' && rewards && hasRewards}
						<div>
							<dt>Unclaimed rewards</dt>
							<dd class="flex items-center gap-1.5" title="{toHuman(rewards.pending, 18)} {rewardSymbol}">
								<span>{fmtSmall(toHuman(rewards.pending, 18))} {rewardSymbol}</span>
								{#if rewardUsd !== undefined}<span class="text-muted-foreground">{fmtUsd(rewardUsd)}</span>{/if}
								<TxButton
									label="Claim"
									successTitle="Rewards claimed"
									variant="ghost"
									size="xs"
									class="-my-1 -mr-2"
									run={async () => {
										const sender = address
										if (!sender) throw new Error('Connect a wallet first.')
										return broadcast((await hydroMsgs()).claimRewardsMsgs(sender))
									}}
									disabled={!rewards?.pending}
									disabledReason="Nothing yet"
									onSuccess={changed}
								/>
							</dd>
						</div>
					{/if}
					<!-- Rewards of an earlier stake, and none now: the form above asks it with the next one. -->
					{#if product === 'hinj' && rewards && hasRewards && !(mode === 'stake' && firstStake)}
						<div>
							<dt>Rewards paid in</dt>
							<dd class="flex items-center gap-1.5">
								<span>{rewardSymbol}</span>
								<TxButton
									label="Switch to {otherRewardType === 'native' ? 'INJ' : 'HDRO'}"
									successTitle="Reward token switched"
									variant="ghost"
									size="xs"
									class="text-muted-foreground -my-1 -mr-2"
									run={async () => {
										const [sender, next] = [address, otherRewardType]
										if (!sender) throw new Error('Connect a wallet first.')
										return broadcast((await hydroMsgs()).setRewardTypeMsgs(sender, next))
									}}
									onSuccess={changed}
								/>
							</dd>
						</div>
					{/if}
				</dl>
				<!-- Only hINJ: Choice has no yINJ→INJ pool to swap through. -->
				{#if mode === 'unstake' && product === 'hinj'}
					<a class="text-muted-foreground hover:text-foreground self-start text-xs underline-offset-2 hover:underline" href="/swap?from={encodeURIComponent(meta.denom)}&to=inj">Swap instantly instead</a>
				{/if}
			</div>
		</Widget>

		<div class="flex min-w-0 flex-col gap-3">
			<Projection apr={chosenApr} failed={chosenApr === undefined && !aprPending(product, rewardOf(product))} mine={injNum(product === 'hinj' ? heldHinj : states.yinj ? yinjToInj(heldYinj, states.yinj) : 0n) || undefined} />

			{#if pending?.length}
				<Section title="Withdrawals" count={pending.length}>
					{#snippet actions()}
						<TxButton
							label={ready.length ? `Claim ${fmtRaw(readyTotal, INJ_DECIMALS)} INJ` : 'Claim'}
							successTitle="INJ claimed"
							variant="outline"
							size="sm"
							class={small}
							run={async () => {
								const [sender, items] = [address, ready]
								if (!sender) throw new Error('Connect a wallet first.')
								return broadcast((await hydroMsgs()).withdrawMsgs(sender, items))
							}}
							disabled={!ready.length}
							disabledReason="Nothing unlocked yet"
							onSuccess={changed}
						/>
					{/snippet}
					<ul>
						{#each pending as w (`${w.product}-${w.batchId}`)}
							<li class={['flex h-11 items-center gap-4 px-3', line]}>
								<span class="w-32 shrink-0 tabular-nums">
									<span class="block leading-4">{fmtRaw(w.amount, INJ_DECIMALS, 2)} <span class="text-muted-foreground text-xs leading-none">INJ</span></span>
									<span class="text-muted-foreground block text-xs leading-4">From {PRODUCTS[w.product].symbol}</span>
								</span>
								<Meter value={w.ready ? 1 : progress(w.unlockAt, WAIT_DAYS)} label="How far along the wait is" size="sm" tone={w.ready ? 'bg-success' : undefined} class="min-w-0 flex-1" />
								{#if w.ready}
									<Badge tone="success">Ready</Badge>
								{:else}
									<span class="w-24 shrink-0 text-right tabular-nums" title={w.executed ? fmtExactTime(w.unlockAt) : 'Waiting for its batch to run: an estimate'}>
										<span class="block leading-4">{fmtLeft(w.unlockAt - Date.now())} left</span>
										<span class="text-muted-foreground block text-xs leading-4">{w.executed ? '' : 'Around '}{fmtDay(w.unlockAt)}</span>
									</span>
								{/if}
							</li>
						{/each}
					</ul>
				</Section>
			{/if}
		</div>
	</div>
</div>
