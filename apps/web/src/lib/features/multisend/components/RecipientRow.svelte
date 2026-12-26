<script lang="ts">
	import { buttonVariants } from '$lib/components/ui/button'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import { ms } from '$lib/motion'
	import { cn } from '$lib/utils'
	import { fade } from 'svelte/transition'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { network } from '../network.svelte'
	import { looksLikeList } from '../parse'
	import { payeeOf, shownProblem } from '../rows'
	import type { Row, RowInput, RowProblem } from '../types'

	// One recipient row: its number, the address (a 0x… one shows its inj1… form as a tooltip), and in 'list' mode the
	// amount with its token (a button that changes this row's token). A problem, once its field is left, marks the cell's
	// edge and says why on the row itself, so nothing moves; fixed, the mark fades. Pasting a list into the address imports
	// it here. Every row is as tall (32px), which lets the table draw only the rows in view.
	// Props: row, index (0-based position in the table), list ('list' mode: the amount column shows), denom (the main
	// token), problem?, locked, removable (not the one empty row of an empty table), focus (bindable: the field being typed
	// in), onchange(fields), onenter(field), onimport(text), onpicktoken(), onremove().
	interface Props {
		row: Row
		index: number
		list: boolean
		denom: string
		problem: RowProblem | undefined
		locked: boolean
		removable: boolean
		focus: 'address' | 'amount' | undefined
		onchange: (fields: Partial<RowInput>) => void
		onenter: (field: 'address' | 'amount') => void
		onimport: (text: string) => void
		onpicktoken: () => void
		onremove: () => void
	}
	let { row, index, list, denom, problem, locked, removable, focus = $bindable(), onchange, onenter, onimport, onpicktoken, onremove }: Props = $props()

	const token = $derived(network.tokenOf(row.denom ?? denom))
	const own = $derived(!!row.denom && row.denom !== denom)
	const shown = $derived(shownProblem(problem, focus))
	const converted = $derived.by(() => {
		const payee = /^0x/i.test(row.address.trim()) ? payeeOf(row.address) : ''
		return typeof payee === 'string' ? undefined : payee.inj
	})
	const n = $derived(index + 1)

	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }, field: 'address' | 'amount') {
		if (event.key !== 'Enter' || event.isComposing) return
		event.preventDefault()
		onenter(field)
	}

	function onpaste(event: ClipboardEvent) {
		const text = event.clipboardData?.getData('text') ?? ''
		if (locked || !looksLikeList(text)) return
		event.preventDefault()
		onimport(text)
	}

	const note = $derived(shown?.address ?? shown?.amount)
	const noteId = $derived(`multisend-note-${row.id}`)
	const input = 'placeholder:text-muted-foreground/60 h-[31px] w-full min-w-0 bg-transparent outline-none'
	// (The address starts 2px lower: its font stands higher in a line, and the number and the amount are on the same one.)
	// A cell's left edge, red while what's in it needs a fix.
	const edge = (bad: boolean) => ['transition-shadow duration-300', bad ? 'shadow-[inset_2px_0_0_var(--color-destructive)]' : 'shadow-[inset_2px_0_0_transparent]']
</script>

<!-- Its fields have no box: the row shows the focus. On a phone the amount goes under the address. With a pointer the remove
     button takes the number's place; a touch screen, which has no hover, shows both. -->
<li
	class={[
		'group/row has-[input:focus]:bg-foreground/[0.03] grid items-start gap-x-2 border-b px-3 transition-colors last:border-b-0',
		list
			? 'grid-cols-[2.25rem_minmax(0,1fr)_1.75rem] sm:grid-cols-[2.25rem_minmax(0,1fr)_11rem_1.75rem] sm:pointer-fine:grid-cols-[2.25rem_minmax(0,1fr)_11rem]'
			: 'grid-cols-[2.25rem_minmax(0,1fr)_1.75rem] sm:pointer-fine:grid-cols-[2.25rem_minmax(0,1fr)]',
	]}
>
	<span
		class={[
			'text-muted-foreground col-start-1 row-start-1 truncate text-xs leading-[31px] tabular-nums',
			removable && !locked && 'sm:pointer-fine:group-focus-within/row:opacity-0 sm:pointer-fine:group-hover/row:opacity-0',
		]}>{n}</span
	>

	<div class={['col-start-2 row-start-1 -ml-1.5 flex min-w-0 items-center gap-2 pl-1.5', edge(!!shown?.address)]}>
		<input
			id="multisend-address-{row.id}"
			class={[input, 'truncate pt-0.5 font-mono text-xs leading-[29px] placeholder:font-sans placeholder:text-[13px]', shown?.address && 'text-destructive']}
			placeholder="inj1… or 0x…"
			aria-label="Address {n}"
			aria-invalid={!!shown?.address}
			aria-describedby={shown?.address ? noteId : undefined}
			title={converted}
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			value={row.address}
			oninput={(e) => onchange({ address: e.currentTarget.value })}
			onkeydown={(e) => onkeydown(e, 'address')}
			{onpaste}
			onfocus={() => (focus = 'address')}
			onblur={() => (focus = undefined)}
			readonly={locked}
		/>
		{#if note}<span id={noteId} class="text-destructive max-w-[55%] shrink-0 truncate text-xs" title={note} transition:fade={{ duration: ms(150) }}>{note}</span>{/if}
	</div>

	{#if list}
		<div class={['col-start-2 row-start-2 -ml-1.5 flex h-[31px] min-w-0 items-center gap-1.5 pl-1.5 max-sm:col-end-[-1] max-sm:-mt-2 sm:col-start-3 sm:row-start-1', edge(!!shown?.amount)]}>
			<input
				id="multisend-amount-{row.id}"
				class={[input, 'truncate leading-[31px] tabular-nums sm:text-right', shown?.amount && 'text-destructive']}
				title={row.amount.length > 14 ? row.amount : undefined}
				inputmode="decimal"
				placeholder="0"
				aria-label="Amount {n}"
				aria-invalid={!!shown?.amount}
				aria-describedby={shown?.amount ? noteId : undefined}
				autocomplete="off"
				value={row.amount}
				oninput={(e) => onchange({ amount: e.currentTarget.value })}
				onkeydown={(e) => onkeydown(e, 'amount')}
				onfocus={() => (focus = 'amount')}
				onblur={() => (focus = undefined)}
				readonly={locked}
			/>
			<button
				type="button"
				class={['focus-visible:ring-ring max-w-24 shrink-0 truncate rounded-sm leading-[31px] outline-none focus-visible:ring-2 disabled:pointer-events-none', own ? 'text-foreground' : 'text-muted-foreground hover:text-foreground']}
				aria-haspopup="dialog"
				aria-label="Token {n}: {token.symbol}"
				title={own ? `${token.symbol} for this row` : 'Change token'}
				disabled={locked}
				onclick={onpicktoken}
			>
				{token.symbol}
			</button>
		</div>
	{/if}

	{#if removable && !locked}
		<Tooltip>
			<TooltipTrigger
				id="multisend-remove-{row.id}"
				aria-label="Remove {n}"
				class={cn(
					buttonVariants({ variant: 'ghost' }),
					'text-muted-foreground hover:text-foreground col-end-[-1] row-start-1 mt-px -mr-1.5 size-7 justify-self-end p-0 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100 sm:pointer-fine:col-start-1 sm:pointer-fine:col-end-2 sm:pointer-fine:-ml-2 sm:pointer-fine:mr-0 sm:pointer-fine:justify-self-start',
				)}
				onclick={onremove}
			>
				<CloseIcon class="size-3.5" aria-hidden="true" />
			</TooltipTrigger>
			<TooltipContent class="tooltip">
				Remove
			</TooltipContent>
		</Tooltip>
	{/if}
</li>
