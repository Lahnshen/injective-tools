<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { handOver } from '$lib/features/multisend/handoff'
	import { MAX_ROWS } from '$lib/features/multisend/rows'
	import { fmtSmall, short, toBase, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokenOf, usdValue } from '$lib/tokens/tokens.svelte'
	import { proportional, type Holder } from '../holders'

	// Sending a token to a list of addresses: the same amount each, or a total divided in proportion to what each holds
	// (rounded down, so the rest stays with the sender). It shows the first five payments, then hands the list to Multisend,
	// which checks and sends it. Multisend takes 10,000 rows: past that, the first 10,000 of the list (the biggest
	// holders) get it.
	// Props: bind:open, recipients (biggest first; `amount`: what each holds, the weight of a proportional send), by (the
	// token those amounts are of), from (the page's name, for Multisend's line).
	interface Props {
		open: boolean
		recipients: Holder[]
		by: string
		from: string
	}
	let { open = $bindable(false), recipients, by, from }: Props = $props()

	const PREVIEW = 5
	let denom = $state(INJ_DENOM)
	let mode = $state<'same' | 'share'>('same')
	let amount = $state('')
	let going = $state(false)

	const token = $derived(tokenOf(denom))
	const kept = $derived(recipients.slice(0, MAX_ROWS))
	const base = $derived(toBase(amount, token.decimals) ?? 0n)
	/** Each payment, in base units; none yet without an amount. */
	const payments = $derived.by(() => {
		if (!base) return []
		if (mode === 'same') return kept.map((r) => ({ address: r.address, amount: base }))
		const { amounts } = proportional(base, kept.map((r) => r.amount))
		return kept.map((r, i) => ({ address: r.address, amount: amounts[i] })).filter((p) => p.amount > 0n)
	})
	const total = $derived(payments.reduce((a, p) => a + p.amount, 0n))
	const left = $derived(mode === 'share' && base ? base - total : 0n)
	const nothing = $derived(kept.length - payments.length)
	const reason = $derived(!base ? 'Enter an amount' : !payments.length ? 'Too little to divide' : undefined)
	const symbol = $derived(token.symbol)
	const show = (raw: bigint) => `${fmtSmall(toHuman(raw, token.decimals))} ${symbol}`

	async function go() {
		if (reason) return
		going = true
		try {
			await handOver({
				rows: payments.map((p) => ({ address: p.address, amount: toHuman(p.amount, token.decimals) })),
				denom,
				mode: mode === 'same' ? 'same' : 'list',
				from,
			})
		} finally {
			going = false
		}
	}
</script>

<Modal bind:open title="Send to {kept.length.toLocaleString('en-US')} {kept.length === 1 ? 'address' : 'addresses'}" bodyClass="flex flex-col gap-3 px-4 pb-4">
	<SegmentedTabs
		bind:value={mode}
		options={[
			{ value: 'same', label: 'The same amount each' },
			{ value: 'share', label: `In proportion to ${by}` },
		]}
		label="How to divide"
	/>
	<AmountInput label={mode === 'same' ? 'Each gets' : 'To divide'} bind:amount bind:denom decimals={token.decimals} balance={knownBalance(denom)} usd={base ? usdValue(denom, base) : undefined} />

	{#if recipients.length > MAX_ROWS}
		<Notice>Multisend takes {MAX_ROWS.toLocaleString('en-US')} addresses: the {MAX_ROWS.toLocaleString('en-US')} biggest holders get it.</Notice>
	{/if}

	{#if payments.length}
		<ul class="tile py-1" aria-label="The first payments">
			{#each payments.slice(0, PREVIEW) as p (p.address)}
				<li class="flex h-7 items-center justify-between gap-3 px-3 text-xs">
					<span class="text-muted-foreground truncate font-mono" title={p.address}>{short(p.address, 10, 6)}</span>
					<span class="shrink-0 tabular-nums" title={toHuman(p.amount, token.decimals)}>{show(p.amount)}</span>
				</li>
			{/each}
			{#if payments.length > PREVIEW}
				<li class="text-muted-foreground flex h-7 items-center px-3 text-xs">and {(payments.length - PREVIEW).toLocaleString('en-US')} more</li>
			{/if}
		</ul>
	{/if}

	{#if payments.length}
		<dl class="rows px-3">
			<div><dt>Total</dt><dd title={toHuman(total, token.decimals)}>{show(total)}</dd></div>
			{#if left}<div><dt>Stays with you</dt><dd title={toHuman(left, token.decimals)}>{show(left)}</dd></div>{/if}
			{#if nothing}<div><dt>Too little to get any</dt><dd>{nothing.toLocaleString('en-US')} {nothing === 1 ? 'address' : 'addresses'}</dd></div>{/if}
		</dl>
	{/if}

	<Button size="lg" class="w-full" disabled={!!reason || going} onclick={go}>
		{#if going}<Spinner class="size-3.5" />{/if}{reason ?? 'Continue in Multisend'}
	</Button>
</Modal>
