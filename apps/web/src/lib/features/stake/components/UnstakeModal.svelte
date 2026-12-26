<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtDay } from '$lib/dates'
	import { toBase } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { MAX_ENTRIES, isEarning, unbondingsWith } from '../math'
	import { accountChanged, stake, validatorOf } from '../state.svelte'
	import type { Delegation } from '../types'
	import ValidatorHeader from './ValidatorHeader.svelte'

	// Unstake INJ from a validator. It stops earning at once and reaches the wallet after the unbonding period. Refused
	// before signing when the chain's limit of pending unbondings with this validator is reached.
	// Props: bind:open, delegation.
	let { open = $bindable(false), delegation }: { open: boolean; delegation: Delegation | undefined } = $props()

	let amount = $state('')
	$effect(() => {
		if (open) amount = ''
	})

	const validator = $derived(delegation ? validatorOf(delegation.validator) : undefined)
	const base = $derived(toBase(amount, INJ_DECIMALS))
	const price = $derived(tokens.prices[INJ_DENOM])
	const human = $derived(Number(amount) || 0)
	const days = $derived(stake.overview?.unbondingDays ?? 21)
	const readyOn = $derived(fmtDay(Date.now() + days * 86_400_000))
	// The chain allows max_entries unbondings per validator at once; the next frees up when the soonest completes.
	const maxEntries = $derived(stake.overview?.maxEntries ?? MAX_ENTRIES)
	const full = $derived(!!delegation && !!stake.account && unbondingsWith(stake.account, delegation.validator) >= maxEntries)
	const freesOn = $derived(full ? stake.account?.unbondings.find((u) => u.validator === delegation?.validator)?.completesAt : undefined)
	const problem = $derived(
		full ? `${maxEntries} unstakes pending` : !base ? 'Enter an amount' : delegation && base > delegation.amount ? 'More than staked' : undefined,
	)

	// The message builders (sdk-ts) load with the first press, not with the page. What's signed is read before the
	// import: the stake and amount on screen when the button was pressed.
	async function run() {
		const [from, value, sender] = [delegation?.validator, base, wallet.injectiveAddress]
		if (!from || !value || !sender) throw new Error('Enter an amount first.')
		const { undelegateMsg } = await import('../messages')
		return broadcast(undelegateMsg(sender, from, value))
	}
</script>

<Modal bind:open title="Unstake INJ">
	{#if delegation && validator}
		<div class="flex flex-col gap-3">
			<ValidatorHeader {validator} label="From" />
			<AmountInput
				label="Amount"
				bind:amount
				denom={INJ_DENOM}
				decimals={INJ_DECIMALS}
				tokenSelect={false}
				balance={delegation.amount}
				presets={['25%', '50%', 'Max']}
				usd={price && human ? human * price : undefined}
			/>
			<dl class="rows px-3">
				<div>
					<dt>Arrives</dt>
					<dd>In your wallet on {readyOn}</dd>
				</div>
				<div>
					<dt>Its rewards so far</dt>
					<dd>Paid out with this transaction</dd>
				</div>
			</dl>
			{#if full}
				<Notice tone="warning">
					The chain allows {maxEntries} unbondings from one validator at a time.{#if freesOn}
						The next can start {fmtDay(freesOn)}.{/if}
				</Notice>
			{:else}
				<Notice tone="warning">{isEarning(validator) ? `Earns nothing for the ${days} days. ` : ''}To keep earning, move it to another validator instead.</Notice>
			{/if}
			<TxButton
				label="Unstake"
				{run}
				disabled={!!problem}
				disabledReason={problem}
				successTitle="Unstaking started"
				onSuccess={() => {
					open = false
					accountChanged()
				}}
			/>
		</div>
	{/if}
</Modal>
