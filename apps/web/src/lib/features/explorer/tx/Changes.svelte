<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import More from '$lib/components/More.svelte'
	import type { Coin, Net } from '../flow'
	import AddressPart from '../parts/AddressPart.svelte'
	import SignedAmount from './SignedAmount.svelte'

	// Each address's net change in a transaction, a row each: the address (by name), what it gained and lost per token in
	// colour with its worth; the fee its payer paid on a line of its own. The first rows, then more on request: a
	// multi-send has hundreds. Props: nets (flow.ts's, signers first), signers, fee? (who paid what; it isn't in the moves).
	let { nets, signers, fee }: { nets: Net[]; signers: string[]; fee?: { payer: string; coins: Coin[] } } = $props()

	const FIRST = 25
	const MORE = 100

	/** The rows: the fee's payer gets one even when nothing else of theirs changed. */
	const rows = $derived(fee && fee.coins.length && !nets.some((n) => n.address === fee.payer) ? [{ address: fee.payer, coins: [] }, ...nets] : nets)
	let count = $state(FIRST)
	$effect(() => {
		void nets
		count = FIRST
	})
</script>

{#each rows.slice(0, count) as row (row.address)}
	<div class="flex min-h-9 items-start justify-between gap-4 border-b px-3 py-2 leading-5 last:border-0">
		<div class="flex min-w-0 items-center gap-2">
			<span class="min-w-0 truncate"><AddressPart address={row.address} /></span>
			{#if signers.includes(row.address)}<Badge>Signer</Badge>{/if}
		</div>
		<div class="flex shrink-0 flex-col items-end">
			{#each row.coins as c (c.denom)}<SignedAmount denom={c.denom} amount={c.amount} usd />{/each}
			{#if fee && fee.payer === row.address}
				{#each fee.coins as c (c.denom)}
					<span class="text-muted-foreground flex items-center gap-1.5 text-xs">Network fee <SignedAmount denom={c.denom} amount={-c.amount} tone={false} icon={false} /></span>
				{/each}
			{/if}
		</div>
	</div>
{/each}
{#if rows.length > count}<More label="Show more ({(rows.length - count).toLocaleString('en-US')} left)" onclick={() => (count += MORE)} />{/if}
