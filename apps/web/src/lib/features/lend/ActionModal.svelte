<script lang="ts">
	// One Hydro Lending asset: supply, withdraw, borrow or repay it (a switcher offers the ones that apply), the amount,
	// what changes, before → after (position, rate, borrow limit and health, estimated here from the contract's prices,
	// LTVs and rate model; the after values roll as you type), and the tx (lending-msgs.ts). The switcher is locked while a
	// tx is being signed or sent, so the action can't change under it.
	// Props: bind:open, bind:action (the one it opens on), market, model (its rate model, when read), supplyApy (the full
	// supply APY, with any staking yield; undefined when that yield is unknown), supplyApyLoading, extraApr (the staking or
	// farm yield on top of interest: 0 for none, undefined while unknown), account (undefined before the account loads or
	// without one), onDone() after a confirmed tx.
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtPct, fmtRaw, fmtSmall, fmtUsd, toBase, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { balances, knownBalance } from '$lib/stores/balances.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { cw20Balance } from '$lib/features/liquid/hydro'
	import { untrack } from 'svelte'
	import {
		FULLY_USED,
		SAFETY_MARGIN,
		available,
		borrowRoom,
		currentRisk,
		isCw20,
		isDust,
		maxBorrow,
		maxWithdraw,
		positionOf,
		riskAfter,
		usdOf,
		type Action,
		type LendAccount,
		type LendMarket,
	} from './lending'
	import { repayAllAmount } from './repay'
	import { apy, borrowRate, fits, supplyRate, utilizationAfter, type RateModel } from './rates'

	interface Props {
		open: boolean
		action: Action
		market: LendMarket
		model: RateModel | undefined
		supplyApy: number | undefined
		supplyApyLoading: boolean
		extraApr: number | undefined
		account: LendAccount | undefined
		onDone: () => void
	}
	let { open = $bindable(false), action = $bindable('supply'), market, model, supplyApy, supplyApyLoading, extraApr, account, onDone }: Props = $props()

	const TITLES: Record<Action, string> = { supply: 'Supply', withdraw: 'Withdraw', borrow: 'Borrow', repay: 'Repay' }

	let amount = $state('')
	let cw20Wallet = $state<bigint>()
	let cw20Failed = $state(false)
	// Numbers each CW20 balance request: an answer for an earlier opening (another asset) must not land in this one.
	let cw20Request = 0
	// A tx is being signed or sent: the switcher stays put.
	let sending = $state(false)

	const address = $derived(wallet.injectiveAddress)
	const symbol = $derived(market.symbol)
	const accountIndex = $derived(account?.accountIndex ?? 0)

	// Each opening starts empty, with a fresh CW20 balance (the shared store may not list hINJ/fhINJ yet). Only `open`
	// is tracked: market data refreshing meanwhile mustn't clear what the user typed.
	$effect(() => {
		if (!open) return
		untrack(() => {
			amount = ''
			cw20Wallet = undefined
			cw20Failed = false
			const key = market.assetKey
			const request = ++cw20Request
			if (!address || !isCw20(key)) return
			cw20Balance(key.cw20, address).then(
				(b) => request === cw20Request && (cw20Wallet = b),
				() => request === cw20Request && (cw20Failed = true),
			)
		})
	})

	const walletRaw = $derived(isCw20(market.assetKey) ? cw20Wallet : knownBalance(market.denom))
	/** Why the wallet's balance isn't there yet, for the button. */
	const noBalance = $derived((isCw20(market.assetKey) ? cw20Failed : balances.error) ? 'Couldn’t read your balance' : 'Loading your balance…')
	/** What the wallet can pay in: for INJ, the balance minus the gas reserve. */
	const walletBalance = $derived(spendable(market.denom, walletRaw))
	const isInj = $derived(market.denom === INJ_DENOM)
	const deposit = $derived(positionOf(account?.deposits, market.denom))
	const debt = $derived(positionOf(account?.debts, market.denom))
	const canWithdraw = $derived(!!account?.deposits.some((p) => p.denom === market.denom && !isDust(p)))
	const raw = $derived(toBase(amount, market.decimals) ?? 0n)
	const fullyUsed = $derived(market.utilization >= FULLY_USED)

	/** The actions this asset offers the account now; the one it opened on always stays. */
	const actions = $derived(
		(['supply', 'withdraw', 'borrow', 'repay'] as Action[]).filter(
			(a) => a === action || (a === 'supply' ? market.depositAllowed : a === 'withdraw' ? canWithdraw : a === 'borrow' ? market.borrowAllowed : debt > 0n),
		),
	)

	function choose(next: string) {
		action = next as Action
		amount = ''
	}

	/** The input's Max: what this action can take at most. */
	const cap = $derived.by(() => {
		switch (action) {
			case 'supply':
				return walletBalance
			case 'withdraw':
				return maxWithdraw(account, market)
			case 'borrow':
				return maxBorrow(account, market)
			case 'repay':
				return walletBalance === undefined ? undefined : walletBalance < debt ? walletBalance : debt
		}
	})

	/** Why the Max is what it is, shown beside "Available": the gas reserve, the debt, the borrow limit or the pool. */
	const capNote = $derived.by((): string | undefined => {
		if (cap === undefined) return
		switch (action) {
			case 'supply':
				return isInj ? GAS_NOTE : undefined
			case 'withdraw':
				// The whole deposit needs no reason; less than it is held back by the pool or by the loan it backs.
				if (cap >= deposit) return
				return cap === available(market) ? 'Limited by what’s left in the pool.' : 'Limited by your borrow limit.'
			case 'borrow':
				return cap === borrowRoom(account, market) ? 'Limited by your borrow limit.' : 'Limited by what the market can lend.'
			case 'repay':
				return cap === debt ? 'Up to what you owe.' : isInj ? GAS_NOTE : undefined
		}
	})

	/**
	 * What a repay sends. The whole debt (as last read) gets a day of interest on top for native assets, since interest
	 * accrues until the tx lands and the contract pays back the excess; CW20 refunds aren't proven, so those send the
	 * amount as typed.
	 */
	const repaySend = $derived(action === 'repay' && debt > 0n && raw === debt && walletBalance !== undefined && !isCw20(market.assetKey) ? repayAllAmount(debt, walletBalance, market.borrowApy) : raw)

	const before = $derived(currentRisk(account))
	const after = $derived(riskAfter(account, market, action, raw))
	const capacityLeft = $derived(BigInt(market.collateralCapacity) - BigInt(market.totalSupplied))

	const problem = $derived.by((): string | undefined => {
		const allowed = { supply: market.depositAllowed, withdraw: market.withdrawAllowed, borrow: market.borrowAllowed, repay: market.repayAllowed }[action]
		if (!allowed) return `${TITLES[action]} is turned off`
		if (raw === 0n) return 'Enter an amount'
		if (address && !account && action !== 'supply') return 'Loading your positions…'
		if (!market.priceUsd && (action === 'borrow' || action === 'withdraw')) return `No price for ${symbol}`
		switch (action) {
			case 'supply':
				if (walletBalance === undefined) return noBalance
				if (raw > walletBalance) return `Not enough ${symbol}`
				if (raw < BigInt(market.minDeposit)) return `Minimum ${fmtRaw(market.minDeposit, market.decimals)} ${symbol}`
				if (raw > capacityLeft) return 'Above the supply cap'
				return
			case 'withdraw':
				if (raw > deposit) return 'More than you supplied'
				if (raw > available(market)) return 'Not enough in the pool'
				if (raw > maxWithdraw(account, market)) return 'Your loan needs this'
				return
			case 'borrow':
				if (raw < BigInt(market.minBorrow)) return `Minimum ${fmtRaw(market.minBorrow, market.decimals)} ${symbol}`
				if (after.limitUsed !== undefined && after.limitUsed > 1 - SAFETY_MARGIN) return 'Above your borrow limit'
				if (raw > maxBorrow(account, market)) return 'Market can’t lend that'
				return
			case 'repay':
				if (walletBalance === undefined) return noBalance
				if (raw > walletBalance) return `Not enough ${symbol}`
				if (raw > debt) return 'More than you owe'
				return
		}
	})

	// The message builders (sdk-ts) load with the first press, not with the page. The action and amount are read once,
	// before the wallet opens.
	async function run() {
		const what = action
		const pay = raw
		const send = repaySend
		sending = true
		try {
			const { borrowMsgs, repayMsgs, supplyMsgs, withdrawMsgs } = await import('./lending-msgs')
			const sender = address!
			const key = market.assetKey
			switch (what) {
				case 'supply':
					return await broadcast(supplyMsgs(sender, accountIndex, key, pay))
				case 'withdraw':
					// The whole deposit: amount left out, so the interest accrued until the tx is withdrawn too (no dust).
					return await broadcast(withdrawMsgs(sender, accountIndex, key, pay === deposit ? undefined : pay))
				case 'borrow':
					return await broadcast(borrowMsgs(sender, accountIndex, key, pay))
				case 'repay':
					return await broadcast(repayMsgs(sender, accountIndex, key, send))
			}
		} finally {
			sending = false
		}
	}

	function done() {
		open = false
		onDone()
	}

	const fmtHealth = (h: number | undefined) => (h === undefined ? '–' : h > 100 ? '>100' : h.toFixed(2))
	const healthTone = (h: number | undefined) => (h === undefined ? '' : h < 1.2 ? 'text-short' : h < 1.5 ? 'text-warning' : '')
	/** The health bar: empty at 1.00 (liquidation), full from 2.00, in the figure's colour. */
	const healthFill = (h: number | undefined) => (h === undefined ? 0 : Math.max(0, Math.min(1, h - 1)))
	const healthBar = (h: number | undefined) => (h === undefined ? undefined : h < 1.2 ? 'bg-short' : h < 1.5 ? 'bg-warning' : 'bg-long')
	const fmtUsed = (u: number | undefined) => (u === undefined ? '–' : u > 9.99 ? '>999%' : fmtPct(u, 1))

	const supplySide = $derived(action === 'supply' || action === 'withdraw')
	const positionNow = $derived(supplySide ? deposit : debt)
	const positionAfter = $derived.by(() => {
		const next = positionNow + (action === 'supply' || action === 'borrow' ? raw : -raw)
		return next > 0n ? next : 0n
	})
	const changes = $derived(raw > 0n)

	/**
	 * The rate this side pays or earns now, and once the amount moves the pool's utilisation (from the contract's rate model,
	 * when it gives today's rate). Undefined where it isn't known.
	 */
	const rateNow = $derived(supplySide ? supplyApy : market.borrowApy)
	const rateAfter = $derived.by(() => {
		if (!model || !fits(model, market)) return rateNow
		const u = utilizationAfter(market, action, raw)
		if (!supplySide) return apy(borrowRate(model, u))
		return extraApr === undefined ? undefined : apy(supplyRate(model, u)) + extraApr
	})
	const hasDebt = $derived(before.debtUsd > 0 || (changes && after.debtUsd > 0))
	const fmtToken = (v: bigint) => fmtSmall(toHuman(v, market.decimals))
</script>

<!-- Before → after; the after value rolls as the amount changes. -->
{#snippet change(now: string, next: string, nowClass = '', nextClass = '')}
	<span class={nowClass}>{now}</span>{#if changes}<span class="text-muted-foreground">{' → '}</span><Rolling value={next} class={nextClass} />{/if}
{/snippet}

<Modal bind:open title="{TITLES[action]} {symbol}">
	<div class="flex flex-col gap-3">
		{#if actions.length > 1}
			<SegmentedTabs value={action} options={actions.map((a) => ({ value: a, label: TITLES[a] }))} label="Action" size="md" disabled={sending} onchange={choose} />
		{/if}

		<!-- "Available" under the amount is this action's cap (Max uses it), with why it's less where it is. -->
		<AmountInput
			label={action === 'withdraw' ? 'You withdraw' : action === 'borrow' ? 'You borrow' : action === 'repay' ? 'You repay' : 'You supply'}
			bind:amount
			denom={market.denom}
			decimals={market.decimals}
			balance={action === 'supply' || action === 'repay' ? walletRaw : undefined}
			max={address ? cap : undefined}
			note={address ? capNote : undefined}
			tokenSelect={false}
			presets={address ? ['25%', '50%', 'Max'] : undefined}
			usd={raw > 0n && market.priceUsd ? usdOf(market, raw) : undefined}
		/>

		<div class="flex flex-col gap-2 px-3">
			<dl class="rows">
				<div>
					<dt>{supplySide ? 'Supplied' : 'Borrowed'}</dt>
					<dd title="{toHuman(positionNow, market.decimals)} {symbol}">
						{@render change(fmtToken(positionNow), fmtToken(positionAfter))}
						{symbol}
					</dd>
				</div>
				<div>
					<dt>{supplySide ? 'Supply APY' : 'Borrow APY'}</dt>
					<dd>
						{#if rateNow !== undefined}
							{@render change(fmtPct(rateNow), fmtPct(rateAfter))}
						{:else if supplyApyLoading}
							<span class="skeleton inline-block h-3 w-10 rounded align-middle" aria-label="Loading"></span>
						{:else}
							<span title="Staking yield unavailable right now">–</span>
						{/if}
					</dd>
				</div>
				{#if supplySide && account}
					<div>
						<dt>Borrow limit</dt>
						<dd>{@render change(fmtUsd(before.borrowLimitUsd), fmtUsd(after.borrowLimitUsd))}</dd>
					</div>
				{/if}
				{#if hasDebt || action === 'borrow'}
					<div>
						<dt>Borrow limit used</dt>
						<dd>{@render change(fmtUsed(before.limitUsed), fmtUsed(after.limitUsed), '', after.limitUsed !== undefined && after.limitUsed > 1 - SAFETY_MARGIN ? 'text-short' : '')}</dd>
					</div>
					<div>
						<dt>Health</dt>
						<dd>{@render change(fmtHealth(before.health), fmtHealth(after.health), healthTone(before.health), healthTone(after.health))}</dd>
					</div>
				{/if}
			</dl>
			<!-- The health it would have, with a line where it stands now. -->
			{#if hasDebt || action === 'borrow'}
				{@const shown = changes ? after.health : before.health}
				<Meter value={healthFill(shown)} label="Health" tone={healthBar(shown)} mark={changes && before.health !== undefined ? healthFill(before.health) : undefined} size="sm" />
			{/if}
		</div>

		{#if supplySide && fullyUsed}
			<Notice tone="warning">{symbol} is fully lent out: withdrawals wait for borrowers to repay.</Notice>
		{:else if action === 'borrow'}
			<Notice>Borrows stop at {fmtPct(1 - SAFETY_MARGIN, 0)} of your borrow limit; liquidation starts at health 1.00.</Notice>
		{:else if action === 'repay' && raw === debt && debt > 0n}
			{#if repaySend > raw}
				<Notice>Sends {fmtToken(repaySend - raw)} {symbol} more, for interest until it lands. What isn’t needed comes back.</Notice>
			{:else}
				<Notice>Interest accrues every second: repay again to clear any dust left.</Notice>
			{/if}
		{/if}

		<TxButton label="{TITLES[action]} {symbol}" successTitle="{TITLES[action]} confirmed" {run} disabled={!!problem} disabledReason={problem} onSuccess={done} />
	</div>
</Modal>
