<script lang="ts">
	import Notice from '$lib/components/Notice.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { typedAmount } from '$lib/amount-field'
	import { fmtUsd, toBase } from '$lib/format'
	import { loadTokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import UploadIcon from '$lib/icons/upload-2-line.svelte'
	import { ms } from '$lib/motion'
	import { fade } from 'svelte/transition'
	import { baseUnits, fromBaseUnits } from '../amounts'
	import { network } from '../network.svelte'
	import { importRows } from '../parse'
	import { totals } from '../plan'
	import { isEmpty, newRow, placeRows, shownProblem } from '../rows'
	import { draft } from '../send.svelte'
	import type { Checked, Imported } from '../types'
	import { readListFile } from './files'
	import ImportActions from './ImportActions.svelte'
	import RecipientRows from './RecipientRows.svelte'
	import TokenPanel from './TokenPanel.svelte'

	// The payments: the main token and ways to fill the table (a CSV, uploaded or dropped anywhere on the page, or a pasted
	// list) in the title bar, then the table, whose header says how amounts are given (per row, or one for every row).
	// Notices above it say what an import changed or skipped, how many rows need a fix (Show lists just those), how many
	// addresses are listed twice, and when the amounts look like base units (Convert).
	// Props: checked (the rows checked), resolve (a token column's text → its token), locked (a send has started: nothing
	// can change).
	interface Props {
		checked: Checked
		resolve: (text: string) => Token | string
		locked: boolean
	}
	let { checked, resolve, locked }: Props = $props()

	const MODES = [
		{ value: 'list', label: 'Per address' },
		{ value: 'same', label: 'Same amount' },
	]

	let error = $state('')
	/** The last import, and how many of its rows didn't fit. */
	let report = $state<Imported & { dropped: number }>()
	/** A file loaded while the table has rows: it replaces them or adds to them, as the user says. */
	let incoming = $state<{ name: string; text: string; count: number }>()
	let dragging = $state(false)
	/** The rows listed by Show (ids): the rows that needed a fix then, kept while they're being fixed. */
	let filter = $state<Set<number>>()
	let editing = $state<{ id: number; field: 'address' | 'amount' }>()

	const token = $derived(network.tokenOf(draft.denom))
	const filled = $derived(draft.rows.filter((r) => !isEmpty(r)).length)
	const empty = $derived(!filled)
	// The row being typed in doesn't count while its problems are hidden (it isn't finished).
	const fixes = $derived.by(() => {
		const typing = editing && checked.problems.get(editing.id)
		return checked.problems.size - (typing && !shownProblem(typing, editing?.field) ? 1 : 0)
	})
	const eachUsd = $derived.by(() => {
		const amount = draft.mode === 'same' ? toBase(draft.sameAmount, token.decimals) : undefined
		return amount ? network.usdValue(draft.denom, amount) : undefined
	})

	/**
	 * A token whose amounts look like base units, with an example. An import converts what can't be anything else; this is
	 * for typed rows, a token picked after the import, and lists that could be either: asked when the wallet couldn't pay
	 * them as they are.
	 */
	const guess = $derived.by(() => {
		if (locked || draft.mode !== 'list' || !network.loaded) return
		for (const [denom, total] of totals(checked.recipients)) {
			const { decimals, symbol } = network.tokenOf(denom)
			const amounts = draft.rows.flatMap((r) => ((r.denom ?? draft.denom) === denom ? [r.amount] : []))
			const reading = baseUnits(amounts, decimals)
			if (!reading || (reading === 'possible' && !(network.known && total > network.balanceOf(denom)))) continue
			const from = amounts.find((a) => fromBaseUnits(a, decimals) !== a)
			if (from) return { denom, decimals, from, to: `${fromBaseUnits(from, decimals)} ${symbol}` }
		}
	})

	// Nothing left to fix: the whole table again.
	$effect(() => {
		if (!checked.problems.size) filter = undefined
	})
	// The table was emptied (New multisend): what the last import did no longer matters.
	$effect(() => {
		if (empty) report = undefined
	})

	function setMode(mode: string) {
		if (!locked) draft.mode = mode === 'same' ? 'same' : 'list'
	}

	function setDenom(denom: string) {
		draft.denom = denom
		draft.sameAmount = ''
	}

	/** Reads a list. Token names and base units need the registry; without it nothing is read. */
	async function read(text: string): Promise<Imported | undefined> {
		if (!network.loaded) await loadTokens()
		if (!network.loaded) error = 'Couldn’t load the token list, so the rows can’t be read yet.'
		const imported = network.loaded ? importRows(text, { mode: draft.mode, denom: draft.denom, resolveToken: resolve, tokenOf: network.tokenOf }) : undefined
		if (imported?.error) error = imported.error
		return imported?.error ? undefined : imported
	}

	/** A pasted or loaded list into the table: at row `at`, in place of the table, or after its rows. */
	async function importText(text: string, where: { at: number } | { replace: boolean }) {
		error = ''
		incoming = undefined
		const imported = await read(text)
		if (!imported || locked) return
		const placed = 'at' in where ? placeRows(draft.rows, imported.rows, where.at) : placeRows(where.replace ? [] : draft.rows, imported.rows)
		report = { ...imported, dropped: placed.dropped }
		if (!imported.rows.length) {
			if (!imported.skipped.length) error = 'No recipients found.'
			return
		}
		draft.rows = placed.rows
		filter = undefined
	}

	async function loadFile(file: File) {
		error = ''
		try {
			const text = await readListFile(file)
			if (empty) return await importText(text, { replace: true })
			// Loading a list twice would pay everyone twice: with rows in the table, it's asked.
			const count = (await read(text))?.rows.length
			if (count !== undefined) incoming = { name: file.name, text, count }
		} catch (err) {
			error = err instanceof Error ? err.message : String(err)
		}
	}

	// A file dropped anywhere on the page: without this the browser would leave the page to open it. Dropped text goes in
	// like typing.
	const hasFile = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')

	function ondragover(event: DragEvent) {
		if (!hasFile(event)) return
		event.preventDefault()
		event.dataTransfer!.dropEffect = locked ? 'none' : 'copy'
		dragging = !locked
	}

	// No relatedTarget: the pointer left the window, not one element for another.
	function ondragleave(event: DragEvent) {
		if (!event.relatedTarget) dragging = false
	}

	function ondrop(event: DragEvent) {
		if (!hasFile(event)) return
		event.preventDefault()
		dragging = false
		const file = event.dataTransfer?.files[0]
		if (file && !locked) void loadFile(file)
	}

	function clear() {
		draft.rows = [newRow()]
		report = incoming = filter = undefined
		error = ''
	}

	function convert({ denom, decimals }: { denom: string; decimals: number }) {
		draft.rows = draft.rows.map((r) => ((r.denom ?? draft.denom) === denom ? { ...r, amount: fromBaseUnits(r.amount, decimals) } : r))
	}

	/** Takes out the rows that need a fix (offered once Show has listed them). */
	function removeBad() {
		const rows = draft.rows.filter((r) => !checked.problems.has(r.id))
		draft.rows = rows.length ? rows : [newRow()]
	}

	const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
	const skippedText = $derived.by(() => {
		if (!report || !(report.skipped.length || report.dropped)) return ''
		const { skipped, dropped } = report
		const parts = skipped.slice(0, 2).map((e) => `line ${e.line} ${e.message}`)
		if (skipped.length > 2) parts.push(`${(skipped.length - 2).toLocaleString('en-US')} more`)
		if (dropped) parts.push(skipped.length ? `${dropped.toLocaleString('en-US')} over the 10,000-row limit` : 'over the 10,000-row limit')
		return `${plural(skipped.length + dropped, 'line')} skipped: ${parts.join(' · ')}`
	})
	/** The notices to show, in order: what stops the send or needs an answer first, then warnings. At most three. */
	const notices = $derived(
		(
			[
				error && 'error',
				fixes > 0 && 'fixes',
				incoming && 'incoming',
				guess && 'guess',
				skippedText && 'skipped',
				report?.rounded && 'rounded',
				checked.duplicates.length && !locked && 'duplicates',
				draft.mode === 'same' && report?.rows.some((r) => r.amount || r.denom) && 'own',
			] as const
		)
			.filter((kind): kind is Exclude<typeof kind, false | '' | 0 | undefined> => !!kind)
			.slice(0, 3),
	)
	/** What an import did that needs nothing: the first of it, one muted line. */
	const info = $derived.by(() => {
		const converted = report?.converted[0]
		if (converted) return `Amounts were in base units: ${converted.from} is ${converted.to} ${converted.symbol}.`
		if (report?.unused.length) return `Not used: ${report.unused.slice(0, 4).join(', ')}${report.unused.length > 4 ? '…' : '.'}`
		return ''
	})
	const link = 'font-medium underline underline-offset-2 hover:no-underline'
</script>

<svelte:window {ondragover} {ondragleave} {ondrop} />

<!-- The whole box is where a file is dropped: it lights up while one is dragged over the page. -->
<Section class="relative">
	{#if dragging}
		<div
			class="bg-background/85 inset-ring-ring pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg inset-ring-2"
			transition:fade={{ duration: ms(120) }}
			aria-hidden="true"
		>
			<span class="flex items-center gap-2 font-medium"><UploadIcon class="size-4" />Drop your CSV</span>
		</div>
	{/if}
	{#snippet header()}
		<div class="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-4">
			<div class="flex min-h-14 min-w-0 items-center"><TokenPanel value={draft.denom} disabled={locked} onchange={setDenom} /></div>
			{#if !locked}<ImportActions {empty} same={draft.mode === 'same'} onfile={loadFile} onpaste={(text, replace) => importText(text, { replace })} onclear={clear} />{/if}
		</div>
	{/snippet}

	<!-- Above the rows, where a long list can't push them out of reach: what blocks sending first, at most three boxes,
	     and what's only informative as one muted line. -->
	{#if notices.length || info}
		<div class="flex flex-col gap-2 border-b p-3">
			{#each notices as kind (kind)}
				{#if kind === 'error'}
					<Notice tone="destructive">{error}</Notice>
				{:else if kind === 'fixes'}
					<Notice tone="destructive">
						{fixes === 1 ? '1 row needs' : `${fixes.toLocaleString('en-US')} rows need`} a fix.
						<button type="button" class={link} onclick={() => (filter = filter ? undefined : new Set(checked.problems.keys()))}>{filter ? 'Show all' : 'Show'}</button>
						{#if filter && !locked}<button type="button" class={['ml-1.5', link]} onclick={removeBad}>Remove {fixes === 1 ? 'it' : 'them'}</button>{/if}
					</Notice>
				{:else if kind === 'incoming' && incoming}
					{@const { name, text, count } = incoming}
					<Notice>
						{name} has {plural(count, 'row')}. The table already has {filled.toLocaleString('en-US')}:
						<button type="button" class={link} onclick={() => importText(text, { replace: true })}>Replace</button>
						<button type="button" class={['ml-1.5', link]} onclick={() => importText(text, { replace: false })}>Add</button>
					</Notice>
				{:else if kind === 'guess' && guess}
					{@const found = guess}
					<Notice tone="warning">
						Are the amounts in base units? {found.from} would be {found.to}.
						<button type="button" class={link} onclick={() => convert(found)}>Convert</button>
					</Notice>
				{:else if kind === 'skipped'}
					<Notice tone="warning">{skippedText}</Notice>
				{:else if kind === 'rounded'}
					<Notice tone="warning">A spreadsheet shortened the amounts (7.58E+18), so they may be rounded. Check the total.</Notice>
				{:else if kind === 'duplicates'}
					<Notice tone="warning">
						{checked.duplicates.length === 1 ? '1 address is listed more than once: it gets' : `${checked.duplicates.length.toLocaleString('en-US')} addresses are listed more than once: each gets`} one payment, its amounts added up.
					</Notice>
				{:else if kind === 'own'}
					<Notice>
						The list has its own amounts. Here every address gets the same.
						<button type="button" class={link} onclick={() => setMode('list')}>Use the list’s</button>
					</Notice>
				{/if}
			{/each}
			{#if info}<p class="text-muted-foreground text-xs leading-4">{info}</p>{/if}
		</div>
	{/if}

	<!-- Like a table's header; the switch says how amounts are given. -->
	<div class="bg-band text-muted-foreground flex h-9 items-center gap-2 border-b px-3 text-xs">
		<span class="w-9 shrink-0">#</span>
		<span class="min-w-0 flex-1 truncate">Recipient{#if filled}<span class={['ml-1.5 tabular-nums', filled > 999 && 'max-sm:hidden']}>{filled.toLocaleString('en-US')}</span>{/if}</span>
		{#if !locked}<SegmentedTabs size="sm" label="Amounts" value={draft.mode} options={MODES} onchange={setMode} />{/if}
	</div>
	<!-- The one amount, where the rows' amounts are in 'list' mode. -->
	{#if draft.mode === 'same'}
		<div class="flex h-9 items-center justify-end gap-x-2 border-b px-3 sm:grid sm:grid-cols-[2.25rem_minmax(0,1fr)_11rem_1.75rem] sm:pointer-fine:grid-cols-[2.25rem_minmax(0,1fr)_11rem]">
			<label class="flex min-w-0 items-center gap-1.5 sm:col-start-3">
				<input
					class="field h-7 w-28 text-right tabular-nums sm:w-auto sm:flex-1"
					inputmode="decimal"
					autocomplete="off"
					placeholder="0"
					aria-label="Amount each"
					value={draft.sameAmount}
					oninput={(event) => (draft.sameAmount = typedAmount(event, token.decimals, draft.sameAmount))}
					readonly={locked}
				/>
				<span class="text-muted-foreground max-w-24 shrink-0 truncate" title={eachUsd === undefined ? undefined : fmtUsd(eachUsd)}>{token.symbol} each</span>
			</label>
		</div>
	{/if}

	<RecipientRows
		problems={checked.problems}
		{filter}
		{locked}
		bind:editing
		onimport={(text, at) => importText(text, { at })}
		onunfilter={() => (filter = undefined)}
	/>
</Section>
