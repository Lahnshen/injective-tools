<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Card from '$lib/components/Card.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtLeft } from '$lib/dates'
	import { fmtRaw, toBase, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import type { GovParams, Proposal } from '../types'

	// Deposits on a proposal in its deposit period: how far it is from the minimum that starts voting, the time left, and
	// a form to add INJ (the amount still missing is offered beside its label).
	// Props: proposal, params (undefined while loading), onchange?() (a deposit was made: reload the proposal).
	let { proposal, params, onchange }: { proposal: Proposal; params: GovParams | undefined; onchange?: () => void } = $props()

	let amount = $state('')
	let now = $state(Date.now())

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000)
		return () => clearInterval(timer)
	})

	const required = $derived(params ? BigInt(proposal.expedited ? params.expeditedMinDeposit : params.minDeposit) : undefined)
	const total = $derived(BigInt(proposal.totalDeposit))
	const left = $derived(required !== undefined && required > total ? required - total : 0n)
	const progress = $derived(required ? Math.min(100, Number((total * 10_000n) / required) / 100) : 0)
	/** The chain refuses a deposit under minDepositRatio × minDeposit (the regular minimum, even when expedited). */
	const smallest = $derived(params ? (BigInt(params.minDeposit) * (toBase(params.minDepositRatio.toFixed(18), 18) ?? 0n)) / 10n ** 18n : 0n)

	const balance = $derived(knownBalance(INJ_DENOM))
	const available = $derived(spendable(INJ_DENOM, balance))
	const base = $derived(toBase(amount, INJ_DECIMALS))
	const price = $derived(tokens.prices[INJ_DENOM])
	const leftHuman = $derived(toHuman(left, INJ_DECIMALS))
	const reason = $derived(
		!base
			? 'Enter an amount'
			: base < smallest
				? `At least ${fmtRaw(smallest, INJ_DECIMALS)} INJ`
				: available !== undefined && base > available
					? 'Not enough INJ'
					: undefined,
	)

	const ends = $derived(Date.parse(proposal.depositEndTime) - now)
	const tip = $derived.by(() => {
		if (!params) return ''
		const burned = [params.burnVoteVeto && 'is vetoed', params.burnVoteQuorum && 'misses quorum'].filter(Boolean)
		const after = `Deposits are refunded when voting ends${burned.length ? `, but burned if the proposal ${burned.join(' or ')}` : ''}.`
		const unfunded =
			required === undefined || !params ? '' : ` If they don't reach ${fmtRaw(required, INJ_DECIMALS)} INJ in time, they're ${params.burnDepositPrevote ? 'burned' : 'refunded'}.`
		return after + unfunded
	})

	// The message builders (sdk-ts) load with the first press, not with the page.
	async function send() {
		const [depositor, value, id] = [wallet.injectiveAddress, base, proposal.id]
		if (!value || !depositor) throw new Error('Enter an amount first.')
		const { depositMsg } = await import('../msgs')
		return broadcast(depositMsg(depositor, id, value))
	}

	function deposited() {
		amount = ''
		onchange?.()
	}

</script>

{#snippet header()}
	<span class="text-muted-foreground text-xs tabular-nums">{ends > 0 ? `Ends in ${fmtLeft(ends)}` : 'Ending'}</span>
	{#if tip}<InfoTip text={tip} label="What happens to deposits" />{/if}
{/snippet}

<Card title="Deposit" actions={header}>
	<Meter value={progress / 100} label="Deposits" />
	<div class="text-muted-foreground mt-1.5 flex h-4 items-center text-xs leading-4 tabular-nums">
		{#if required !== undefined}
			<span><span class="text-foreground font-medium">{fmtRaw(total, INJ_DECIMALS)}</span> of {fmtRaw(required, INJ_DECIMALS)} INJ</span>
		{:else}
			<span class="skeleton h-3 w-32 rounded-sm"></span>
		{/if}
	</div>

	<AmountInput
		class="mt-3"
		label="Amount"
		bind:amount
		denom={INJ_DENOM}
		decimals={INJ_DECIMALS}
		tokenSelect={false}
		presets={left > 0n ? [leftHuman] : []}
		{balance}
		max={available}
		note={GAS_NOTE}
		usd={price && base ? Number(toHuman(base, INJ_DECIMALS)) * price : undefined}
	/>

	<TxButton class="mt-3" label="Deposit" run={send} disabled={!!reason} disabledReason={reason} successTitle="Deposit made" onSuccess={deposited} />
</Card>
