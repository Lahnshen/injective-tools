<script lang="ts">
	import { onMount, untrack } from 'svelte'
	import Notice from '$lib/components/Notice.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtShare } from '$lib/format'
	import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { useClock } from '../clock.svelte'
	import { idleStake, injNumber, isEarning, mainValidator } from '../math'
	import { stakeRates } from '../projection'
	import { hasPosition, loadAccount, loadMarket, myStakes, refreshAccount, stake, typicalApr, validatorOf } from '../state.svelte'
	import type { Delegation, Validator } from '../types'
	import Delegations from './Delegations.svelte'
	import MoveIdleModal from './MoveIdleModal.svelte'
	import MoveModal from './MoveModal.svelte'
	import Network from './Network.svelte'
	import Overview from './Overview.svelte'
	import Projection from './Projection.svelte'
	import StakeModal from './StakeModal.svelte'
	import Unbondings from './Unbondings.svelte'
	import UnstakeModal from './UnstakeModal.svelte'
	import ValidatorsTable from './ValidatorsTable.svelte'

	// The Validators view of /stake: how much of your stake earns nothing (with the button that moves it), the main
	// figures, the projection beside the network's figures, your delegations and unbondings, the validator set, and the
	// staking dialogs they open.
	// The real rewards, read again this often while the page is in view; the count runs on between reads.
	const REWARDS_REFRESH_MS = 60_000

	useClock()
	onMount(() => {
		void loadMarket()
		if (!tokens.loaded) void loadTokens()
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && wallet.injectiveAddress && !stake.accountLoading) void refreshAccount()
		}, REWARDS_REFRESH_MS)
		return () => clearInterval(timer)
	})

	let stakeOpen = $state(false)
	let stakeTo = $state<string>()
	let unstakeOpen = $state(false)
	let moveOpen = $state(false)
	let idleOpen = $state(false)
	let selected = $state<Delegation>()

	// The account's position, again whenever the connected account changes (cleared on disconnect). A dialog opened for
	// the previous account closes: its stake isn't this account's. Untracked so the store's own updates don't re-run it.
	$effect(() => {
		const address = wallet.injectiveAddress
		untrack(() => {
			unstakeOpen = moveOpen = idleOpen = false
			void loadAccount(address)
		})
	})

	// The projection starts from your stake, at what it earns now. More stake would get what the part that pays gets; with
	// none, the typical rate.
	const mine = $derived(stake.account ? injNumber(stake.account.totalStaked) : 0)
	const rates = $derived(stake.validators.length ? stakeRates(myStakes()) : undefined)

	// Stake with a jailed validator, or one that left the active set or keeps all rewards, earns nothing until it's moved.
	// From a hundredth of the whole on: less isn't worth a line up here, and its row in the table says so too.
	const idle = $derived(stake.account ? idleStake(stake.account, validatorOf) : [])
	const idleTotal = $derived(idle.reduce((sum, d) => sum + d.amount, 0n))
	const idleMatters = $derived(!!stake.account && idleTotal > 0n && idleTotal * 100n >= stake.account.totalStaked)
	const idleWhy = $derived.by(() => {
		const all = stake.account!.delegations.filter((d) => d.amount > 0n).length
		const out = idle.every((d) => !isEarning(validatorOf(d.validator)))
		const which = all === 1 ? 'its validator' : idle.length === all ? `all ${all} validators` : `${idle.length} of your ${all} validators`
		const many = idle.length > 1
		return `${which} ${out ? (many ? 'aren’t active anymore' : 'isn’t active anymore') : many ? 'pay nothing' : 'pays nothing'}`
	})

	function openStake(validator?: Validator) {
		// "Stake INJ" with stake already: your largest validator that pays, changeable in the dialog.
		stakeTo = validator?.operatorAddress ?? (stake.account && mainValidator(stake.account, validatorOf))
		stakeOpen = true
	}
	function unstake(delegation: Delegation) {
		selected = delegation
		unstakeOpen = true
	}
	function move(delegation: Delegation) {
		selected = delegation
		moveOpen = true
	}
</script>

<div class="flex flex-col gap-3">
	{#if idleMatters}
		<Notice tone="warning" class="rounded-lg">
			{idleTotal === stake.account!.totalStaked ? 'Your stake' : `${fmtShare(injNumber(idleTotal) / mine)} of your stake`} earns nothing: {idleWhy}.
			{#snippet action()}<Button variant="outline" size="xs" onclick={() => (idleOpen = true)}>Move it</Button>{/snippet}
		</Notice>
	{/if}
	<Overview onstake={() => openStake()} />
	<div class="grid gap-3 lg:grid-cols-3 lg:[&>:first-child]:col-span-2">
		<Projection apr={rates?.pay ?? typicalApr()} myApr={rates?.all} failed={!stake.validators.length && !!stake.marketError} mine={mine || undefined} />
		<Network bonded={hasPosition()} />
	</div>
	<Delegations onstake={openStake} onunstake={unstake} onmove={move} />
	<Unbondings />
	<ValidatorsTable onstake={openStake} />
</div>

<StakeModal bind:open={stakeOpen} validator={stakeTo} />
<UnstakeModal bind:open={unstakeOpen} delegation={selected} />
<MoveModal bind:open={moveOpen} delegation={selected} />
<MoveIdleModal bind:open={idleOpen} />
