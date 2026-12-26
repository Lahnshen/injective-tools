<script lang="ts">
	import ArrowRightIcon from '$lib/icons/arrow-right-line.svelte'
	import More from '$lib/components/More.svelte'
	import type { Move } from '../flow'
	import AddressPart from '../parts/AddressPart.svelte'
	import SignedAmount from './SignedAmount.svelte'

	// A transaction's token moves one by one, in the order they happened: from, to, amount (36px rows; on a phone To under
	// From). Mints and burns say so. The first rows, then more on request: an airdrop moves tokens to a thousand addresses,
	// and every address shown is looked up for its name. Props: moves.
	let { moves }: { moves: Move[] } = $props()

	const FIRST = 25
	const MORE = 100
	let count = $state(FIRST)
	$effect(() => {
		void moves
		count = FIRST
	})
</script>

<div>
	<table class="w-full table-fixed">
		<thead class="text-muted-foreground text-xs">
			<tr class="border-b">
				<th class="h-8 px-3 text-left font-normal">From</th>
				<th class="h-8 w-6 max-sm:hidden" aria-hidden="true"></th>
				<th class="h-8 px-3 text-left font-normal max-sm:hidden">To</th>
				<th class="h-8 w-[38%] px-3 text-right font-normal max-sm:w-[46%]">Amount</th>
			</tr>
		</thead>
		<tbody>
			{#each moves.slice(0, count) as m, i (i)}
				<tr class="h-9 border-b leading-4 last:border-0">
					<td class="px-3 max-sm:py-1.5">
						<div class="truncate">{#if m.from}<AddressPart address={m.from} />{:else}<span class="text-muted-foreground">Minted</span>{/if}</div>
						<div class="text-muted-foreground truncate text-xs sm:hidden">to {#if m.to}<AddressPart address={m.to} />{:else}burn{/if}</div>
					</td>
					<td class="max-sm:hidden"><ArrowRightIcon class="text-muted-foreground mx-auto block size-3.5" aria-label="to" /></td>
					<td class="px-3 max-sm:hidden">
						<div class="truncate">{#if m.to}<AddressPart address={m.to} />{:else}<span class="text-muted-foreground">Burned</span>{/if}</div>
					</td>
					<td class="px-3 text-right"><div class="truncate"><SignedAmount denom={m.denom} amount={m.amount} sign={false} /></div></td>
				</tr>
			{/each}
		</tbody>
	</table>
	{#if moves.length > count}<More label="Show more ({(moves.length - count).toLocaleString('en-US')} left)" onclick={() => (count += MORE)} />{/if}
</div>
