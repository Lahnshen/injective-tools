<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import { fmtAmount, fmtRaw, toBase, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import type { GovParams } from '../types'

	// The initial deposit of a new proposal, in INJ: the amount (a tile, under a line in the form's card; Max keeps the gas
	// reserve, one preset for the minimum deposit) and a line on what this amount does. The chain refuses a proposal whose
	// initial deposit is under minInitialDepositRatio × minDeposit; with minDeposit or more, voting starts at once,
	// otherwise others have the deposit period to add the rest. Starts empty.
	// Props: params (undefined while loading, null when they couldn't be), bind:value (INJ base units; 0n when empty),
	// bind:error (why the amount can't be used, for the submit button, or '').
	let { params, value = $bindable(0n), error = $bindable('') }: { params: GovParams | null | undefined; value: bigint; error: string } = $props()

	let amount = $state('')

	const base = $derived(toBase(amount, INJ_DECIMALS) ?? 0n)
	const balance = $derived(knownBalance(INJ_DENOM))
	const available = $derived(spendable(INJ_DENOM, balance))
	const price = $derived(tokens.prices[INJ_DENOM])

	const minDeposit = $derived(params ? BigInt(params.minDeposit) : undefined)
	// The chain rounds minDeposit × ratio to an integer; rounding up here never lets through less than it asks for.
	const minInitial = $derived.by(() => {
		if (!params || minDeposit === undefined) return undefined
		const ppm = BigInt(Math.round(params.minInitialDepositRatio * 1e6))
		return (minDeposit * ppm + 999_999n) / 1_000_000n
	})
	const tooLow = $derived(!!base && minInitial !== undefined && base < minInitial)

	const problem = $derived(
		params === null ? 'Couldn’t load the rules'
		: !params ? 'Loading…'
		: !base ? 'Enter a deposit'
		: tooLow ? `At least ${fmtRaw(minInitial ?? 0n, INJ_DECIMALS)} INJ`
		: available !== undefined && base > available ? 'Not enough INJ'
		: '',
	)

	$effect(() => {
		value = base
		error = problem
	})

	/** 172800 → "2 days"; under a day, in hours. */
	function period(seconds: number) {
		const days = seconds / 86_400
		if (days >= 1) return `${fmtAmount(days, 1)} day${days === 1 ? '' : 's'}`
		const hours = Math.round(seconds / 3_600)
		return `${hours} hour${hours === 1 ? '' : 's'}`
	}

	const full = $derived(minDeposit !== undefined ? fmtRaw(minDeposit, INJ_DECIMALS) : '')
	const least = $derived(minInitial !== undefined ? fmtRaw(minInitial, INJ_DECIMALS) : '')

	const refunds = $derived.by(() => {
		if (!params) return ''
		const burns = [params.burnVoteVeto && 'is vetoed', params.burnVoteQuorum && 'misses quorum'].filter(Boolean).join(' or ')
		const short = `if it doesn’t reach ${full} INJ within ${period(params.depositPeriodSeconds)}`
		return (
			`Deposits are refunded when the proposal ends${burns ? `, unless it ${burns}: then they are burned` : ''}. ` +
			(params.burnDepositPrevote ? `They are also burned ${short}.` : `Also refunded ${short}.`)
		)
	})
</script>

<div class="flex flex-col gap-2">
	<AmountInput
		label="Deposit"
		bind:amount
		denom={INJ_DENOM}
		decimals={INJ_DECIMALS}
		tokenSelect={false}
		{balance}
		max={available}
		note={GAS_NOTE}
		presets={minDeposit !== undefined ? [toHuman(minDeposit, INJ_DECIMALS)] : []}
		usd={price && base ? Number(toHuman(base, INJ_DECIMALS)) * price : undefined}
	/>
	<div class="text-muted-foreground flex min-h-4 items-center gap-1.5 px-3 text-xs leading-4">
		{#if params === undefined}
			<span class="skeleton h-3 w-48 rounded"></span>
		{:else if params}
			<span class="min-w-0">
				{#if tooLow}
					<span class="text-destructive">At least {least} INJ to submit.</span>
				{:else if minDeposit !== undefined && base >= minDeposit}
					Voting starts at once.
				{:else if base}
					Others have {period(params.depositPeriodSeconds)} to add the rest to {full} INJ.
				{:else}
					At least {least} INJ; {full} INJ starts voting at once.
				{/if}
			</span>
			<InfoTip text={refunds} label="Deposit refunds" />
		{/if}
	</div>
</div>
