<script lang="ts">
	import More from '$lib/components/More.svelte'
	import type { Table } from './describe/types'
	import Parts from './parts/Parts.svelte'

	// Many of a kind, a row each (describe/types.ts, Table): a batch's orders, a payout's recipients, relayed prices. Each
	// section stands under a band with its name and how many it holds ("Placed 6"); the first band has the headers too.
	// Columns no row fills aren't shown; with little room some are left out and others become a second, muted line. The
	// first rows of a section show, the rest on request.
	// Props: table.
	let { table }: { table: Table } = $props()

	const FIRST = $derived(table.abreast ? 12 : 8)
	let open = $state<Record<string, boolean>>({})
	const sections = $derived(
		table.sections
			.filter((s) => s.rows.length)
			.map((s) => ({ ...s, shown: open[s.label] ? s.rows : s.rows.slice(0, FIRST), folds: s.rows.length > FIRST })),
	)

	const columns = $derived(
		table.columns
			.map((c, at) => ({ ...c, at }))
			.filter(({ at }) => sections.some((s) => s.rows.some((r) => r[at]?.length)))
			// Whichever comes first is what a row starts with.
			.map((c, i) => (i ? c : { ...c, end: false, narrow: undefined })),
	)
	/** The columns that become a second line of this one where there's little room. */
	const unders = $derived(new Map(columns.map((c) => [c.at, columns.filter((u) => typeof u.narrow === 'object' && u.narrow.under === c.label)])))
	// The last column still there with little room ends at the box's edge.
	const lastNarrow = $derived(columns.findLastIndex((c) => !c.narrow))
	const cell = (c: (typeof columns)[number], i: number) => [
		'border-b',
		c.end && 'text-right',
		i === 0 ? 'pl-3' : 'pl-3 @min-[34rem]:pl-4',
		i === columns.length - 1 && 'pr-3',
		i === lastNarrow && '@max-[34rem]:pr-3',
		c.narrow && '@max-[34rem]:hidden',
	]
	const count = (n: number) => (n > 1 ? n.toLocaleString('en-US') : '')
</script>

{#snippet more(section: (typeof sections)[number], className?: string)}
	<More
		class={className}
		label={open[section.label] ? 'Show less' : `Show all ${section.rows.length.toLocaleString('en-US')}`}
		aria-expanded={!!open[section.label]}
		onclick={() => (open[section.label] = !open[section.label])}
	/>
{/snippet}

{#if table.abreast}
	{#each sections as section, s (section.label)}
		<p class={['bg-band text-muted-foreground flex h-8 items-center gap-1.5 border-b px-3 text-xs tabular-nums', s && 'border-t']}>{section.label}<span>{count(section.rows.length)}</span></p>
		<div class="overflow-clip">
			<!-- Each cell has its line on the right and below; the outermost ones run into the box's own. -->
			<ul class="-mr-px -mb-px grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))]">
				{#each section.shown as row, i (i)}
					<li class="flex h-8 min-w-0 items-center justify-between gap-3 border-r border-b px-3 tabular-nums">
						{#each columns as c, j (c.at)}<span class={['truncate', j ? 'shrink-0' : 'text-muted-foreground min-w-0']}><Parts parts={row[c.at] ?? []} plain /></span>{/each}
					</li>
				{/each}
			</ul>
		</div>
		{#if section.folds}{@render more(section)}{/if}
	{/each}
{:else}
	<div class="@container">
		<table class="w-full border-separate border-spacing-0 tabular-nums">
			{#each sections as section, s (section.label)}
				{@const last = s === sections.length - 1}
				<tbody>
					<tr class="bg-band text-muted-foreground h-8 text-xs whitespace-nowrap">
						{#each s ? [] : columns as c, i (c.at)}
							<th scope="col" class={['text-left font-normal', cell(c, i)]}>{#if i}{c.label}{:else}{section.label} <span class="ml-0.5">{count(section.rows.length)}</span>{/if}</th>
						{:else}
							<th scope="rowgroup" colspan={columns.length} class="border-b px-3 text-left font-normal">{section.label} <span class="ml-0.5">{count(section.rows.length)}</span></th>
						{/each}
					</tr>
					{#each section.shown as row, i (i)}
						<tr class={['h-9', last && '[&:last-child>td]:border-b-0']}>
							{#each columns as c, j (c.at)}
								<td class={['py-1.5 leading-4', cell(c, j)]}>
									{#if row[c.at]?.length}<Parts parts={row[c.at]} plain />{:else if j === 0}–{/if}
									{#each unders.get(c.at) ?? [] as u (u.at)}
										{#if row[u.at]?.length}<span class="text-muted-foreground mt-0.5 hidden text-xs @max-[34rem]:block"><Parts parts={row[u.at]} plain /></span>{/if}
									{/each}
								</td>
							{/each}
						</tr>
					{/each}
					{#if section.folds}<tr><td colspan={columns.length} class={['p-0', !last && 'border-b']}>{@render more(section, 'border-t-0')}</td></tr>{/if}
				</tbody>
			{/each}
		</table>
	</div>
{/if}
