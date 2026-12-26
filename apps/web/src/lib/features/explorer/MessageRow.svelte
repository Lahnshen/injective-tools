<script lang="ts">
	import ChevronIcon from '$lib/icons/arrow-right-s-line.svelte'
	import type { ExplorerMessage } from './api'
	import { subaccountOwner } from './describe/lookups'
	import { row, value } from './describe/parts'
	import { fromExplorer, labelOf } from './describe/registry'
	import type { Description, DetailRow } from './describe/types'
	import DescriptionView, { hasBody, sentenceOf } from './DescriptionView.svelte'
	import Fields from './Fields.svelte'
	import { parseAddress } from './links'
	import Parts from './parts/Parts.svelte'

	// One message of a transaction or a proposal. Of several, a row: its number, its sentence and its type; opened, its
	// details (the describer's rows and groups, or the raw fields of a type nobody describes), in line with the sentence.
	// The only one is its details alone: the page's headline has just said what it does.
	// Props: message, index (0-based), description? (undefined while it is being described), signer? (the only account that
	// signed, inj1…: rows that just repeat it aren't shown), only? (default false), open? (bindable; of several).
	interface Props {
		message: ExplorerMessage
		index: number
		description?: Description
		signer?: string
		only?: boolean
		open?: boolean
	}
	let { message, index, description, signer, only = false, open = $bindable(false) }: Props = $props()

	/** 'MsgCreateSpotLimitOrder', for who knows the chain's own names; the whole type on hover. */
	const type = $derived(message.type.split('.').at(-1) ?? message.type)
	const title = $derived(description?.title ?? labelOf(fromExplorer(message)))
	const sentence = $derived(description && !description.generic ? sentenceOf(description) : [])
	/** A row that only repeats who signed: "Staker inj1…", their own subaccount. */
	function signed({ value: [part, ...more] }: DetailRow): boolean {
		if (!signer || more.length) return false
		if (part?.kind === 'address') return parseAddress(part.address)?.injective === signer
		const sub = part?.kind === 'subaccount' ? subaccountOwner(part.id) : undefined
		return sub?.owner === signer && sub.index === 0n
	}
	/** What's under the sentence: the rows and groups. */
	const details = $derived(description && !description.generic ? { ...description, summary: [], rows: description.rows?.filter((r) => !signed(r)) } : undefined)
	const opens = $derived(!description || description.generic || (details && hasBody(details)))
	const typeRow = $derived(row('Message', value(type, { mono: true, title: message.type })))
</script>

{#if only}
	{#if !description}
		<div class="flex flex-col gap-2.5 px-3 py-3" aria-busy="true" aria-label="Loading">
			{#each ['w-64', 'w-80', 'w-56'] as width (width)}<span class={['skeleton block h-3.5 max-w-full rounded', width]}></span>{/each}
		</div>
	{:else if details}
		<DescriptionView description={{ ...details, rows: [typeRow, ...(details.rows ?? [])] }} />
	{:else}
		<DescriptionView description={{ title, summary: [], rows: [typeRow] }} />
		<div class="border-t px-3 py-2.5"><Fields value={message.value} /></div>
	{/if}
{:else}
	<div class="@container border-b last:border-0">
		<!-- The button is stretched over the row; the sentence's links stay clickable above it. -->
		<div class={['relative flex min-h-9 items-center gap-2.5 px-3 py-2 leading-5', opens && 'hover:bg-foreground/[0.04]']}>
			<span class="text-muted-foreground w-5 shrink-0 text-xs tabular-nums">{index + 1}</span>
			<span class="min-w-0 flex-1 [&_a]:relative [&_a]:z-10">{#if sentence.length}<Parts parts={sentence} />{:else}{title}{/if}</span>
			<span class="text-muted-foreground max-w-[16rem] shrink-0 truncate font-mono text-xs @max-[44rem]:hidden" title={message.type}>{type}</span>
			{#if opens}
				<button
					type="button"
					class="text-muted-foreground focus-visible:after:ring-ring flex size-4 shrink-0 items-center justify-center outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset"
					aria-expanded={open}
					aria-label="{title}, details"
					onclick={() => (open = !open)}><ChevronIcon class={['size-4 transition-transform duration-100', open && 'rotate-90']} aria-hidden="true" /></button
				>
			{/if}
		</div>
		{#if open && opens}
			<!-- 12px + the number's 20px + 10px: the details start where the sentence does. -->
			<div class="appear mb-2 ml-[29px] border-l">
				{#if !description}
					<span class="skeleton m-3 block h-3.5 w-64 rounded"></span>
				{:else if details}
					<DescriptionView description={details} />
				{:else}
					<div class="px-3 py-1"><Fields value={message.value} /></div>
				{/if}
			</div>
		{/if}
	</div>
{/if}
