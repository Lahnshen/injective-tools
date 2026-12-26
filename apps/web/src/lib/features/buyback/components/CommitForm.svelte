<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtPct, fmtRaw, fmtUsd } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable as spendableOf } from '$lib/injective/gas'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { fraction, injNumber, ONE_INJ, shareUsd } from '../math'
	import type { BuybackAccount, BuybackRound } from '../types'

	// The commit form, inside the join card, for an account that can commit now: whole INJ between the contract's
	// minimum and what the address may commit, keeping the app's GAS_RESERVE; under the button, what it could earn.
	// "Commit" hands the amount to `oncommit`, which runs the steps (commit.svelte.ts, CommitDialog).
	// Props: account (can commit), round, busy (a commit is running), oncommit(amount).
	interface Props {
		account: BuybackAccount
		round: BuybackRound
		busy: boolean
		oncommit: (amount: bigint) => void
	}
	let { account, round, busy, oncommit }: Props = $props()

	let amount = $state('')

	/** What the wallet can commit: whole INJ, after the gas reserve. Undefined while its balance isn't known. */
	const spendable = $derived.by(() => {
		const inj = spendableOf(INJ_DENOM, knownBalance(INJ_DENOM))
		return inj === undefined ? undefined : (inj / ONE_INJ) * ONE_INJ
	})
	const maxCommit = $derived(BigInt(account.maxCommit))
	const max = $derived(spendable !== undefined && spendable < maxCommit ? spendable : maxCommit)
	const min = $derived(BigInt(round.minCommit))
	const commit = $derived(/^\d+$/.test(amount) ? BigInt(amount) * ONE_INJ : 0n)

	const problem = $derived.by(() => {
		if (!amount) return 'Enter an amount'
		if (!/^\d+$/.test(amount)) return 'Whole INJ only'
		if (commit < min) return `At least ${fmtRaw(min, INJ_DECIMALS)} INJ`
		if (commit > maxCommit) return `At most ${fmtRaw(maxCommit, INJ_DECIMALS)} INJ`
		if (spendable === undefined) return 'Loading your balance…'
		if (commit > spendable) return 'Not enough INJ'
		return undefined
	})

	const total = $derived(BigInt(round.totalCommitted) + commit)
	const cap = $derived(BigInt(round.roundCap))
	const usd = $derived(round.injPriceUsd !== null && commit > 0n ? injNumber(commit) * round.injPriceUsd : undefined)
	const atNow = $derived(round.basketUsd !== null ? shareUsd(round.basketUsd, commit, total) : undefined)
	const atCap = $derived(round.basketUsd !== null ? shareUsd(round.basketUsd, commit, cap > total ? cap : total) : undefined)
	const limits = $derived(`${fmtRaw(round.minCommit, INJ_DECIMALS)}–${fmtRaw(round.walletCap, INJ_DECIMALS)} whole INJ per address, one commit a round; ${GAS_NOTE}`)
</script>

<div class="flex flex-col gap-3">
	<!-- The input counts whole INJ (decimals 0), so its max is in whole INJ too. -->
	<AmountInput label="You commit" bind:amount denom={INJ_DENOM} decimals={0} tokenSelect={false} max={max / ONE_INJ} note={limits} {usd} />

	<Notice tone="warning">Your INJ is burned; a commit can’t be undone.</Notice>
	<div class="flex flex-col gap-2">
		<Button size="lg" class="w-full text-[13px]" disabled={busy || !!problem} aria-busy={busy} onclick={() => !busy && !problem && oncommit(commit)}>
			{#if busy}
				<Spinner class="size-3.5" />Committing…
			{:else if problem}
				{problem}
			{:else}
				Commit {fmtRaw(commit, INJ_DECIMALS)} INJ
			{/if}
		</Button>
		<p class="text-muted-foreground flex items-center justify-center gap-1 text-xs">
			You’ll sign a free message first
			<InfoTip
				label="About the signature"
				text="A commit needs a one-time ticket from Injective's BuyBack service. You sign a sign-in message (free, no transaction); Injective Tools passes it to Injective for the ticket and keeps nothing."
			/>
		</p>
	</div>

	{#if commit > 0n && round.basketUsd !== null}
		<dl class="rows">
			<div>
				<dt>Your share now</dt>
				<dd>{fmtPct(fraction(commit, total), 2)}</dd>
			</div>
			<div>
				<dt>If no one else commits</dt>
				<dd>{fmtUsd(atNow)}</dd>
			</div>
			<div>
				<dt>
					If the round fills
					<InfoTip label="About the estimate" text="At today's prices: your share shrinks as others commit, and the basket's value moves until the auction ends." />
				</dt>
				<dd>{fmtUsd(atCap)}</dd>
			</div>
		</dl>
	{/if}
</div>
