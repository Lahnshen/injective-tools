<script lang="ts">
	// Placeholder rows for a two-line table while its first page loads, as tall as the real rows. One entry per column:
	// the bar's width class, right (right-aligned), lines (1 or 2; default 2) and wide (a column hidden on a phone; 'xl': in
	// any window under 1280px).
	// Props: columns, rows? (default 10).
	type Column = { width: string; right?: boolean; lines?: 1 | 2; wide?: boolean | 'xl' }
	let { columns, rows = 10 }: { columns: Column[]; rows?: number } = $props()
</script>

{#each { length: rows }, i (i)}
	<tr class="border-b last:border-0" aria-hidden="true">
		{#each columns as column, c (c)}
			<td class={['py-2', c === 0 || c === columns.length - 1 ? 'px-3' : 'px-3', column.wide && (column.wide === 'xl' ? 'max-xl:hidden' : 'max-sm:hidden')]}>
				<!-- Bars of 12px in 16px lines, like the text they stand for. -->
				<div class={['flex flex-col gap-1 py-0.5', column.right && 'items-end']}>
					<span class={['skeleton block h-3 max-w-full rounded', column.width]}></span>
					{#if (column.lines ?? 2) === 2}<span class="skeleton block h-3 w-3/5 rounded"></span>{/if}
				</div>
			</td>
		{/each}
	</tr>
{/each}
