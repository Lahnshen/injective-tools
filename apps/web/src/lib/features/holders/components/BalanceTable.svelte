<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import More from '$lib/components/More.svelte'
	import { fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import ArrowUpIcon from '$lib/icons/arrow-up-s-line.svelte'
	import AlertIcon from '$lib/icons/error-warning-line.svelte'
	import type { Token } from '$lib/tokens/types'
	import type { CheckRow, SortKey } from '../balances'

	// The balance checker's table: #, the address as given, a column per token, the worth; the totals in a band at the foot.
	// Every column sorts (a second click turns it round). A balance being read is a shimmer as wide as a figure, one that
	// failed a mark; 0 is a muted dash. 100 rows are drawn, then more on demand.
	// Props: rows (sorted and filtered), tokens, sums (each token's total over every row), worthOf, total (worth of all),
	// bind:sort, bind:ascending, version (changes when balances come in).
	interface Props {
		rows: CheckRow[]
		tokens: Token[]
		sums: Record<string, bigint>
		worthOf: (row: CheckRow) => number | undefined
		total: number | undefined
		sort: SortKey
		ascending: boolean
		version: number
	}
	let { rows, tokens, sums, worthOf, total, sort = $bindable(), ascending = $bindable(), version }: Props = $props()

	const STEP = 100
	let shown = $state(STEP)
	const visible = $derived((void version, rows.slice(0, shown)))

	function by(key: SortKey) {
		if (sort === key) ascending = !ascending
		else {
			sort = key
			// The list's order and addresses read from the top; amounts biggest first.
			ascending = key === 'n' || key === 'address'
		}
	}

	// Rows are changed in place as balances come in: reading `version` redraws a cell when they do.
	const cellOf = (row: CheckRow, denom: string) => (void version, row.cells[denom])
	const worthNow = (row: CheckRow) => (void version, worthOf(row))

	const head = 'h-8 px-3 font-normal'
	/** Token columns after the first are dropped on a phone. */
	const narrow = (i: number) => (i > 0 ? 'max-sm:hidden' : '')
</script>

{#snippet sorter(key: SortKey, label: string, right = true)}
	<button
		type="button"
		class={['hover:text-foreground focus-visible:ring-ring inline-flex max-w-full items-center gap-0.5 rounded-sm outline-none focus-visible:ring-2', right && 'flex-row-reverse', sort === key && 'text-foreground']}
		aria-label="Sort by {label}"
		onclick={() => by(key)}
	>
		<span class="truncate">{label}</span>
		{#if sort === key}
			{@const Icon = ascending ? ArrowUpIcon : ArrowDownIcon}
			<Icon class="size-3.5 shrink-0" aria-hidden="true" />
		{:else}
			<span class="size-3.5 shrink-0"></span>
		{/if}
	</button>
{/snippet}

{#if !rows.length}
	<EmptyState title="No addresses here" />
{:else}
	<div class="overflow-x-auto">
		<!-- From sm up every token has a column, as wide as it needs; on a phone only the first one stays. -->
		<table class="w-full table-fixed text-[13px] sm:min-w-(--width)" style:--width="{18 + tokens.length * 7}rem">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b">
					<th class="{head} w-14 text-left max-sm:hidden">{@render sorter('n', '#', false)}</th>
					<th class="{head} w-48 text-left max-sm:w-auto">{@render sorter('address', 'Address', false)}</th>
					{#each tokens as t, i (t.denom)}
						<th class="{head} text-right {narrow(i)}" aria-sort={sort === `denom:${t.denom}` ? (ascending ? 'ascending' : 'descending') : undefined}>{@render sorter(`denom:${t.denom}`, t.symbol)}</th>
					{/each}
					<th class="{head} w-28 text-right">{@render sorter('worth', 'Worth')}</th>
				</tr>
			</thead>
			<tbody>
				{#each visible as row (row.n)}
					{@const worth = worthNow(row)}
					<tr class="h-9 border-b">
						<td class="text-muted-foreground px-3 tabular-nums max-sm:hidden">{row.n.toLocaleString('en-US')}</td>
						<td class="px-3"><Address address={row.text} explorer head={8} tail={6} class="font-mono text-xs" /></td>
						{#each tokens as t, i (t.denom)}
							{@const cell = cellOf(row, t.denom)}
							<td class="truncate px-3 text-right tabular-nums {narrow(i)}">
								{#if cell === undefined}
									<span class="skeleton ml-auto block h-3.5 w-14 rounded-sm"></span>
								{:else if cell === 'failed'}
									<span class="text-warning inline-flex items-center gap-1 text-xs" title="Couldn’t read this balance"><AlertIcon class="size-3.5" aria-hidden="true" />Failed</span>
								{:else if cell === 0n}
									<span class="text-muted-foreground">–</span>
								{:else}
									<span class="settle inline-block" title={toHuman(cell, t.decimals)}>{fmtSmall(toHuman(cell, t.decimals))}</span>
								{/if}
							</td>
						{/each}
						<td class="px-3 text-right tabular-nums">
							<span class={!worth ? 'text-muted-foreground' : ''}>{worth ? fmtUsd(worth) : '–'}</span>
						</td>
					</tr>
				{/each}
			</tbody>
			<tfoot>
				<tr class="bg-band h-9 font-medium">
					<td class="px-3 max-sm:hidden"></td>
					<td class="px-3">Total</td>
					{#each tokens as t, i (t.denom)}
						<td class="px-3 text-right tabular-nums {narrow(i)}" title={toHuman(sums[t.denom] ?? 0n, t.decimals)}>{fmtSmall(toHuman(sums[t.denom] ?? 0n, t.decimals))}</td>
					{/each}
					<td class="px-3 text-right tabular-nums">{total ? fmtUsd(total) : '–'}</td>
				</tr>
			</tfoot>
		</table>
	</div>
	{#if rows.length > shown}
		<More label="Show more ({(rows.length - shown).toLocaleString('en-US')} left)" onclick={() => (shown += STEP)} />
	{/if}
{/if}
