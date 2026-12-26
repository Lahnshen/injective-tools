<script lang="ts">
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtDay, fmtLeft } from '$lib/dates'
	import { fmtAmount, fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { MAX_ENTRIES, idleStake, injNumber, mainValidator, redelegationLockedUntil, redelegationsBetween } from '../math'
	import { accountChanged, stake, validatorOf } from '../state.svelte'
	import ValidatorBadge from './ValidatorBadge.svelte'
	import ValidatorPicker from './ValidatorPicker.svelte'

	// Moves all the stake that earns nothing to one validator that pays, in one transaction (a redelegation each): what
	// moves from where, the new validator (the account's largest that pays, unless another is chosen), and what it earns
	// there. Stake that itself arrived by a move that isn't complete can't move yet: it's left out, and said.
	// Props: bind:open.
	let { open = $bindable(false) }: { open: boolean } = $props()

	const account = $derived(stake.account)
	const idle = $derived(account ? idleStake(account, validatorOf) : [])
	const lockOf = (validator: string) => (account ? redelegationLockedUntil(account, validator) : undefined)
	const moving = $derived(idle.filter((d) => !lockOf(d.validator)))
	const locked = $derived(idle.filter((d) => lockOf(d.validator)))
	const total = $derived(moving.reduce((sum, d) => sum + d.amount, 0n))

	let to = $state<string>()
	$effect(() => {
		if (open) to = account && mainValidator(account, validatorOf)
	})

	const price = $derived(tokens.prices[INJ_DENOM])
	const yearly = $derived(injNumber(total) * ((to && validatorOf(to)?.apr) || 0))
	const maxEntries = $derived(stake.overview?.maxEntries ?? MAX_ENTRIES)
	const full = $derived(!!account && !!to && moving.some((d) => redelegationsBetween(account, d.validator, to!) >= maxEntries))
	/** When all of it may move again: as long as an old validator could still be slashed for what it did (see MoveModal). */
	const again = $derived(
		Math.max(
			0,
			...moving.map((d) => {
				const v = validatorOf(d.validator)
				if (v?.status === 'unbonded') return 0
				return v?.unbondsAt ? v.unbondsAt.getTime() - Date.now() : (stake.overview?.unbondingDays ?? 21) * 86_400_000
			}),
		),
	)
	const problem = $derived(!moving.length ? 'Can’t move yet' : !to ? 'Choose a validator' : full ? `${maxEntries} moves pending` : undefined)

	// The message builders (sdk-ts) load with the first press. What's signed is read before the import: what's on screen.
	async function run() {
		const [from, target, sender] = [moving, to, wallet.injectiveAddress]
		if (!from.length || !target || !sender) throw new Error('Choose a validator first.')
		const { redelegateMsg } = await import('../messages')
		return broadcast(from.map((d) => redelegateMsg(sender, d.validator, target, d.amount)))
	}
</script>

<Modal bind:open title="Move stake that earns nothing">
	<div class="flex flex-col gap-3">
		{#if moving.length}
			<ul class="tile max-h-40 overflow-y-auto px-3 py-1.5" aria-label="From">
				{#each moving as d (d.validator)}
					{@const v = validatorOf(d.validator)}
					<li class="flex h-7 items-center gap-1.5">
						<span class="truncate" title={v?.moniker}>{v?.moniker ?? d.validator}</span>
						{#if v}<ValidatorBadge validator={v} />{/if}
						<span class="ml-auto shrink-0 pl-2 tabular-nums">{fmtRaw(d.amount, 18, 2)} <span class="text-muted-foreground text-xs leading-none">INJ</span></span>
					</li>
				{/each}
			</ul>
		{/if}
		{#each locked as d (d.validator)}
			<Notice>{fmtRaw(d.amount, 18, 2)} INJ with {validatorOf(d.validator)?.moniker ?? d.validator} was moved there recently: it can move again on {fmtDay(lockOf(d.validator)!)}.</Notice>
		{/each}
		<ValidatorPicker bind:value={to} label="To" exclude={idle.map((d) => d.validator)} />
		<dl class="rows px-3">
			<div>
				<dt>Earns there</dt>
				<dd>{#if yearly > 0}{fmtAmount(yearly, 2)} INJ a year{#if price}<span class="text-muted-foreground ml-1.5">{fmtUsd(yearly * price)}</span>{/if}{:else}–{/if}</dd>
			</div>
			{#if moving.some((d) => d.rewards > 0n)}
				<div>
					<dt>Its rewards so far</dt>
					<dd>Paid out with this transaction</dd>
				</div>
			{/if}
			{#if again > 0}
				<div>
					<dt>Can move it again</dt>
					<dd>In {fmtLeft(again)}</dd>
				</div>
			{/if}
		</dl>
		<TxButton
			label="Move {fmtRaw(total, 18, 2)} INJ"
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
</Modal>
