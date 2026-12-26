<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtAmount, fmtUsd, toBase } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, GAS_RESERVE, spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { isEarning } from '../math'
	import { accountChanged, stake, validatorOf } from '../state.svelte'
	import ValidatorHeader from './ValidatorHeader.svelte'
	import ValidatorPicker from './ValidatorPicker.svelte'

	// Stake INJ with a validator: the amount (Max keeps GAS_RESERVE for fees), the validator (changeable here, from a
	// searchable list; the list shows at once when none is chosen), what it earns a year as you type, and a warning when
	// the validator would pay nothing.
	// Props: bind:open, validator? (operator address; none: choose one here).
	let { open = $bindable(false), validator }: { open: boolean; validator: string | undefined } = $props()

	let amount = $state('')
	let to = $state<string>()
	let picking = $state(false)
	// A fresh form each time it opens.
	$effect(() => {
		if (open) {
			amount = ''
			to = validator
			picking = !validator
		}
	})

	const chosen = $derived(to ? validatorOf(to) : undefined)
	const balance = $derived(knownBalance(INJ_DENOM))
	const available = $derived(spendable(INJ_DENOM, balance))
	const base = $derived(toBase(amount, INJ_DECIMALS))
	const price = $derived(tokens.prices[INJ_DENOM])
	const human = $derived(Number(amount) || 0)
	const yearly = $derived(human * (chosen?.apr ?? 0))
	const days = $derived(stake.overview?.unbondingDays ?? 21)
	const problem = $derived(
		!chosen ? 'Choose a validator' : !base ? 'Enter an amount' : balance !== undefined && base > balance ? 'Not enough INJ' : undefined,
	)

	// The message builders (sdk-ts) load with the first press, not with the page. What's signed is read before the
	// import: the validator and amount on screen when the button was pressed.
	async function run() {
		const [target, value, sender] = [chosen?.operatorAddress, base, wallet.injectiveAddress]
		if (!target || !value || !sender) throw new Error('Enter an amount first.')
		const { delegateMsg } = await import('../messages')
		return broadcast(delegateMsg(sender, target, value))
	}
</script>

<Modal bind:open title="Stake INJ">
	<div class="flex flex-col gap-3">
		<AmountInput
			label="Amount"
			bind:amount
			denom={INJ_DENOM}
			decimals={INJ_DECIMALS}
			tokenSelect={false}
			{balance}
			max={available}
			note={GAS_NOTE}
			presets={['25%', '50%', 'Max']}
			usd={price && human ? human * price : undefined}
		/>
		{#if picking || !chosen}
			<ValidatorPicker bind:value={to} label="Stake with" onpick={() => (picking = false)} />
		{:else}
			<ValidatorHeader validator={chosen}>
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => (picking = true)}>Change</Button>{/snippet}
			</ValidatorHeader>
		{/if}
		{#if chosen && chosen.commission >= 1}
			<Notice tone="warning">This validator keeps all rewards: you’d earn nothing.</Notice>
		{:else if chosen && !isEarning(chosen)}
			<Notice tone="warning">Inactive validator: stake here earns nothing.</Notice>
		{:else if balance !== undefined && base && base <= balance && balance - base < GAS_RESERVE}
			<Notice tone="warning">Leaves under 0.01 INJ to pay fees next time.</Notice>
		{/if}
		<dl class="rows px-3">
			<div>
				<dt>Earns about</dt>
				<dd>{#if yearly > 0}{fmtAmount(yearly, 2)} INJ a year{#if price}<span class="text-muted-foreground ml-1.5">{fmtUsd(yearly * price)}</span>{/if}{:else}–{/if}</dd>
			</div>
			<div>
				<dt>Unstaking takes</dt>
				<dd>{days} days, earning nothing</dd>
			</div>
		</dl>
		<TxButton
			label="Stake"
			{run}
			disabled={!!problem}
			disabledReason={problem}
			successTitle="Staked"
			onSuccess={() => {
				open = false
				accountChanged()
			}}
		/>
	</div>
</Modal>
