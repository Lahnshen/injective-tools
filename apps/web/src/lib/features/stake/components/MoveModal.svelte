<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtDay, fmtLeft } from '$lib/dates'
	import { toBase } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { MAX_ENTRIES, paysNothing, redelegationLockedUntil, redelegationsBetween } from '../math'
	import { accountChanged, stake, validatorOf } from '../state.svelte'
	import type { Delegation } from '../types'
	import ValidatorHeader from './ValidatorHeader.svelte'
	import ValidatorPicker from './ValidatorPicker.svelte'

	// Move stake from one validator to another at once (a redelegation), without the unbonding wait: the amount, then the
	// new validator from a searchable list of the active set. Refused before signing where the chain would refuse it:
	// stake that arrived by a move can't move again until that one completes, and a pair allows max_entries moves at a time.
	// Props: bind:open, delegation (the stake to move).
	let { open = $bindable(false), delegation }: { open: boolean; delegation: Delegation | undefined } = $props()

	let amount = $state('')
	let to = $state<string>()
	$effect(() => {
		if (open) {
			amount = ''
			to = undefined
		}
	})

	const from = $derived(delegation ? validatorOf(delegation.validator) : undefined)
	const base = $derived(toBase(amount, INJ_DECIMALS))
	const price = $derived(tokens.prices[INJ_DENOM])
	const human = $derived(Number(amount) || 0)
	const days = $derived(stake.overview?.unbondingDays ?? 21)
	const maxEntries = $derived(stake.overview?.maxEntries ?? MAX_ENTRIES)
	const lockedUntil = $derived(delegation && stake.account ? redelegationLockedUntil(stake.account, delegation.validator) : undefined)
	const pairFull = $derived(!!delegation && !!to && !!stake.account && redelegationsBetween(stake.account, delegation.validator, to) >= maxEntries)
	const problem = $derived(
		lockedUntil
			? `Locked until ${fmtDay(lockedUntil)}`
			: !base
				? 'Enter an amount'
				: delegation && base > delegation.amount
					? 'More than staked'
					: !to
						? 'Choose a validator'
						: pairFull
							? `${maxEntries} moves pending`
							: undefined,
	)

	// The message builders (sdk-ts) load with the first press, not with the page. What's signed is read before the
	// import: the stake, amount and validator on screen when the button was pressed.
	async function run() {
		const [src, dst, value, sender] = [delegation?.validator, to, base, wallet.injectiveAddress]
		if (!src || !dst || !value || !sender) throw new Error('Enter an amount and choose a validator first.')
		const { redelegateMsg } = await import('../messages')
		return broadcast(redelegateMsg(sender, src, dst, value))
	}
</script>

<Modal bind:open title="Move stake" description={from && paysNothing(from) ? 'It earns again right away.' : 'It keeps earning, with no wait.'}>
	{#if delegation && from}
		<div class="flex flex-col gap-3">
			<ValidatorHeader validator={from} label="From" />
			<AmountInput
				label="Amount"
				bind:amount
				denom={INJ_DENOM}
				decimals={INJ_DECIMALS}
				tokenSelect={false}
				balance={delegation.amount}
				presets={['50%', 'Max']}
				usd={price && human ? human * price : undefined}
			/>
			<ValidatorPicker bind:value={to} label="To" exclude={[delegation.validator]} />

			{#if lockedUntil}
				<Notice tone="warning">This stake was moved here recently. The chain lets it move again on {fmtDay(lockedUntil)}; unstaking works now.</Notice>
			{:else if pairFull}
				<Notice tone="warning">The chain allows {maxEntries} pending moves between two validators.</Notice>
			{/if}
			<!-- The chain locks a move for as long as its old validator could still be slashed: the whole period, what's left of
			     it for one that already left the active set, nothing (no entry at all) once that's over. -->
			<dl class="rows px-3">
				<div>
					<dt>Can move it again</dt>
					<dd>{from.status === 'unbonded' ? 'Right away' : `In ${from.unbondsAt ? fmtLeft(from.unbondsAt.getTime() - Date.now()) : `${days} days`}`}</dd>
				</div>
				<div>
					<dt>Its rewards so far</dt>
					<dd>Paid out with this transaction</dd>
				</div>
			</dl>
			<TxButton
				label="Move"
				{run}
				disabled={!!problem}
				disabledReason={problem}
				successTitle="Stake moved"
				onSuccess={() => {
					open = false
					accountChanged()
				}}
			/>
		</div>
	{/if}
</Modal>
