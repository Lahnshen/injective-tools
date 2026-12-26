<script lang="ts">
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import AddIcon from '$lib/icons/add-line.svelte'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { tick } from 'svelte'
	import RecipientRow from './RecipientRow.svelte'
	import { network } from '../network.svelte'
	import { isEmpty, MAX_ROWS, newRow } from '../rows'
	import { draft } from '../send.svelte'
	import type { Row, RowInput, RowProblem } from '../types'

	// The table of recipients (draft.rows). A long one folds to its first rows: nobody reads a thousand of them, and what's
	// under the table stays in reach. Open, every row is as tall as the others, so only the ones in view (and a screen's
	// worth around them) are drawn: 5,000 pasted rows scroll as smoothly as ten. Only the rows in `filter` when it's set
	// (each keeps its number, and none is folded away). Enter moves on: address → amount → the next row's address, adding a
	// row at the end. One token list serves every row's token button.
	// Props: problems (by row id), filter? (row ids to show), locked, bind:editing (the field being typed in),
	// onimport(text, at) (a list pasted into row `at`), onunfilter().
	interface Props {
		problems: Map<number, RowProblem>
		filter: Set<number> | undefined
		locked: boolean
		editing: { id: number; field: 'address' | 'amount' } | undefined
		onimport: (text: string, at: number) => void
		onunfilter: () => void
	}
	let { problems, filter, locked, editing = $bindable(), onimport, onunfilter }: Props = $props()

	/** Rows drawn beyond the screen's edges, so a quick scroll doesn't show blank space. */
	const AROUND = 30

	const list = $derived(draft.mode === 'list')
	const matching = $derived(filter ? draft.rows.filter((r) => filter.has(r.id)) : draft.rows)

	/** A list longer than this folds, to this many rows: never to hide just two or three. */
	const FOLDS_OVER = 12
	const FOLDED = 8
	const folds = $derived(!filter && matching.length > FOLDS_OVER)
	let open = $state(false)
	const listed = $derived(folds && !open ? matching.slice(0, FOLDED) : matching)
	// A list that was open and got short, or was cleared: the next long one starts folded.
	$effect(() => {
		if (!folds) open = false
	})

	/** Opens or folds the list. Folded from far down, the page goes back to where the list starts. */
	async function toggle() {
		open = !open
		await tick()
		const top = table?.getBoundingClientRect().top ?? 0
		if (!open && top < 0) scrollTo({ top: scrollY + top - innerHeight / 3 })
	}

	// The window of rows drawn, from where the list is on the page (it scrolls with the window). A row's height is measured
	// from a drawn one: on a phone the amount goes under the address.
	let table = $state<HTMLOListElement>()
	let rowHeight = $state(32)
	let span = $state({ start: 0, end: 60 })
	function measure() {
		if (!table) return
		const drawn = table.querySelector<HTMLElement>('li:not(:last-child)') // the last one has no line under it
		if (drawn?.offsetHeight) rowHeight = drawn.offsetHeight
		const top = table.getBoundingClientRect().top
		const start = Math.max(0, Math.floor(-top / rowHeight) - AROUND)
		const end = Math.max(start, Math.ceil((innerHeight - top) / rowHeight) + AROUND)
		if (start !== span.start || end !== span.end) span = { start, end }
	}
	let frame = 0
	const remeasure = () => {
		cancelAnimationFrame(frame)
		frame = requestAnimationFrame(measure)
	}
	// Again when the rows or how they're laid out change.
	$effect(() => {
		void [listed.length, list, table]
		remeasure()
	})
	const start = $derived(Math.min(span.start, listed.length))
	const shown = $derived(listed.slice(start, span.end))
	/** Row id → position in the table, to number filtered rows. */
	const positions = $derived(filter ? new Map(draft.rows.map((r, i) => [r.id, i])) : undefined)

	function update(id: number, fields: Partial<RowInput>) {
		const i = draft.rows.findIndex((r) => r.id === id)
		if (i < 0) return
		draft.rows = draft.rows.with(i, { ...draft.rows[i], ...fields })
	}

	/** Opens a folded list for a row it hides; scrolls one that isn't drawn into view, and waits until it is. */
	async function reveal(id: number) {
		const at = matching.findIndex((r) => r.id === id)
		if (at >= listed.length) {
			open = true
			await tick()
		}
		if (!table || at < 0 || (at >= start && at < span.end)) return
		const top = table.getBoundingClientRect().top + scrollY + at * rowHeight
		scrollTo({ top: Math.max(0, top - innerHeight / 2) })
		measure()
	}

	async function focusField(id: number, field: 'address' | 'amount' | 'remove') {
		await tick()
		await reveal(id)
		await tick()
		// The one empty row left has no Remove: its address then.
		const target = document.getElementById(`multisend-${field}-${id}`) ?? document.getElementById(`multisend-address-${id}`)
		target?.focus()
	}

	/** Adds an empty row at the end and puts the cursor in it. */
	function addRow() {
		if (locked || draft.rows.length >= MAX_ROWS) return
		const row = newRow()
		// Someone typing rows one by one sees them all.
		open = true
		draft.rows = [...draft.rows, row]
		if (filter) onunfilter()
		void focusField(row.id, 'address')
	}

	function onenter(row: Row, index: number, field: 'address' | 'amount') {
		if (field === 'address' && list) return void focusField(row.id, 'amount')
		if (filter) {
			const next = shown[shown.indexOf(row) + 1]
			if (next) void focusField(next.id, 'address')
			return
		}
		const next = draft.rows[index + 1]
		if (!next) return addRow()
		void focusField(next.id, 'address')
	}

	// The focus moves to the row that takes the removed one's place, so Remove can be pressed again.
	function remove(row: Row) {
		const at = shown.indexOf(row)
		const next = shown[at + 1] ?? shown[at - 1]
		const rows = draft.rows.filter((r) => r !== row)
		draft.rows = rows.length ? rows : [newRow()]
		if (!rows.length) void focusField(draft.rows[0].id, 'address')
		else if (next) void focusField(next.id, 'remove')
	}

	// The row whose token is being picked; `seq` mounts a fresh list (empty search) each time.
	let picking = $state<{ id: number; seq: number }>()
	let pickerOpen = $state(false)
	const pickedRow = $derived(picking && draft.rows.find((r) => r.id === picking!.id))

	function pickToken(row: Row) {
		picking = { id: row.id, seq: (picking?.seq ?? 0) + 1 }
		pickerOpen = true
	}

	// The main token clears the row's own: it follows the main token again.
	function setToken(denom: string) {
		if (pickedRow) update(pickedRow.id, { denom: denom === draft.denom ? undefined : denom })
	}

	const band = 'hover:text-foreground focus-visible:ring-ring inline-flex min-w-0 items-center gap-1.5 rounded-sm outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50'

	const setFocus = (id: number, field: 'address' | 'amount' | undefined) => {
		if (field) editing = { id, field }
		else if (editing?.id === id) editing = undefined
	}
</script>

<svelte:window onscroll={remeasure} onresize={remeasure} />

<!-- The rows not drawn keep their place as padding, so the page is as long as the whole table. -->
<ol bind:this={table} class="flex flex-col" aria-label="Recipients" style:padding-top="{start * rowHeight}px" style:padding-bottom="{Math.max(0, listed.length - start - shown.length) * rowHeight}px">
	{#each shown as row, i (row.id)}
		{@const index = positions?.get(row.id) ?? start + i}
		<RecipientRow
			{row}
			{index}
			{list}
			denom={draft.denom}
			problem={problems.get(row.id)}
			{locked}
			removable={draft.rows.length > 1 || !isEmpty(row)}
			bind:focus={() => (editing?.id === row.id ? editing.field : undefined), (field) => setFocus(row.id, field)}
			onchange={(fields) => update(row.id, fields)}
			onenter={(field) => onenter(row, index, field)}
			onimport={(text) => onimport(text, index)}
			onpicktoken={() => pickToken(row)}
			onremove={() => remove(row)}
		/>
	{/each}
</ol>

<!-- The line that closes the list, like More. While a long list is open it stays at the bottom of the window: folding it
     again takes no scrolling. -->
{#if !locked || folds}
	<div class={['bg-band text-muted-foreground flex h-9 items-center justify-between gap-3 border-t px-3 text-xs', folds && open && 'sticky bottom-0 z-[5]']}>
		{#if folds}
			<button type="button" class={band} aria-expanded={open} onclick={toggle}>
				{open ? 'Show less' : `Show all ${matching.length.toLocaleString('en-US')}`}<ArrowDownIcon class={['size-3.5 transition-transform duration-150', open && 'rotate-180']} aria-hidden="true" />
			</button>
		{/if}
		{#if !locked}
			<button type="button" class={band} disabled={draft.rows.length >= MAX_ROWS} title={draft.rows.length >= MAX_ROWS ? 'At most 10,000 rows' : undefined} onclick={addRow}>
				<AddIcon class="size-3.5" aria-hidden="true" />Add recipient
			</button>
		{/if}
	</div>
{/if}

{#if picking && pickedRow}
	{#key picking.seq}
		<TokenSelect bind:open={pickerOpen} value={pickedRow.denom ?? draft.denom} tokens={network.testnet ? network.list : undefined} held={network.testnet ? network.held : undefined} label="Token for row {(positions?.get(pickedRow.id) ?? draft.rows.indexOf(pickedRow)) + 1}" onchange={setToken}>
			{#snippet trigger()}{/snippet}
		</TokenSelect>
	{/key}
{/if}
