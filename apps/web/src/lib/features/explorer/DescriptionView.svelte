<script lang="ts" module>
	import type { Description, Group } from './describe/types'

	/** The detail rows worth a line (a describer may leave a value empty). */
	export const rowsOf = (d: Description) => (d.rows ?? []).filter((r) => r.value.length > 0)

	/** The groups that hold something. */
	const groupsOf = (d: Description): Group[] => (d.groups ?? []).filter((g) => (g.table ? g.table.sections.some((s) => s.rows.length) : g.items.length))

	/** The sentence, unless it only repeats the title in plain words ("Relay Pyth Pro prices" under that title). */
	export function sentenceOf(d: Description) {
		const plain = d.summary.every((p) => p.kind === 'text')
		return plain && d.summary.map((p) => (p.kind === 'text' ? p.text : '')).join('').trim() === d.title ? [] : d.summary
	}

	/** Whether a Description has anything below its title: a sentence, detail rows or groups. */
	export const hasBody = (d: Description) => sentenceOf(d).length > 0 || rowsOf(d).length > 0 || groupsOf(d).length > 0
</script>

<script lang="ts">
	import DescriptionGroup from './DescriptionGroup.svelte'
	import Parts from './parts/Parts.svelte'

	// What a message does, in words, below its title: the sentence, the detail rows (labels beside values, like the
	// Overview's; stacked when the space is narrow) and its groups, one under another. It runs from edge to edge of the box
	// it's in: text starts 12px in, a group's band and lines don't.
	// Props: description, depth? (0 for a transaction's message; its nested items are 1, 2…).
	let { description, depth = 0 }: { description: Description; depth?: number } = $props()

	// Label beside value from 18rem of the list's own width (a container query: a nested list is narrower than the page),
	// in the Overview's 8rem column when there is room; label above value below 18rem.
	const GRID = 'grid grid-cols-1 gap-x-3 gap-y-1.5 leading-5 @min-[18rem]:grid-cols-[7rem_minmax(0,1fr)] @min-[36rem]:grid-cols-[8rem_minmax(0,1fr)]'
	const sentence = $derived(sentenceOf(description))
	const rows = $derived(rowsOf(description))
	const groups = $derived(groupsOf(description))
</script>

{#if sentence.length || rows.length}
	<div class="flex min-w-0 flex-col gap-2 px-3 py-2.5">
		{#if sentence.length}<div class="leading-5"><Parts parts={sentence} /></div>{/if}
		{#if rows.length}
			<div class="@container">
				<dl class={GRID}>
					{#each rows as row, i (i)}
						<!-- Stacked, a label hugs its value: its margin takes back the row gap. -->
						<dt class="text-muted-foreground -mb-1.5 truncate @min-[18rem]:mb-0" title={row.label}>{row.label}</dt>
						<dd class="min-w-0"><Parts parts={row.value} plain /></dd>
					{/each}
				</dl>
			</div>
		{/if}
	</div>
{/if}
{#each groups as group, i (i)}
	<DescriptionGroup {group} depth={depth + 1} class={i || sentence.length || rows.length ? 'border-t' : undefined} />
{/each}
