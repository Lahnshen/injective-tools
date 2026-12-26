<script lang="ts" module>
	/** Words that only join the facts around them ("on", " and ", ", "): they step back, so the facts stand out. */
	const JOINS = /^[\s,.:;·()]*(?:(?:on|at|for|to|from|with|and|of|by|in|the|via|as|or|into|over|worth|a|an|its|each)[\s,.:;()]*)*$/i
</script>

<script lang="ts">
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import { short } from '$lib/format'
	import type { Part, Tone } from '../describe/types'
	import CodeBlock from '../CodeBlock.svelte'
	import { LINK, txPath } from '../links'
	import AddressPart from './AddressPart.svelte'
	import AmountPart from './AmountPart.svelte'
	import IdPart from './IdPart.svelte'
	import MarketPart from './MarketPart.svelte'
	import SubaccountPart from './SubaccountPart.svelte'

	// A Description's parts (describe/types.ts) as one sentence that wraps: plain words, values, token amounts with their
	// logos, named and linked addresses, market tickers, links and badges. One weight for all of it: the facts stand out
	// because the words that join them are muted. A code part is a block of its own (detail rows only). Inline, and sized by
	// the text around it, so it can sit in a headline or a table.
	// Props: parts, plain? (in a detail row or a table's cell: no logos, and units are muted, as a Figure's), headline? (a
	// page's own sentence: one colour, nothing in it steps back).
	let { parts, plain = false, headline = false }: { parts: Part[]; plain?: boolean; headline?: boolean } = $props()

	const tones: Record<Tone, 'neutral' | Exclude<Tone, 'muted'>> = {
		muted: 'neutral',
		success: 'success',
		destructive: 'destructive',
		warning: 'warning',
		long: 'long',
		short: 'short',
	}
</script>

<span class="[overflow-wrap:anywhere]">
	{#each parts as part, i (i)}
		{#if part.kind === 'text'}
			{#if !headline && (part.muted || JOINS.test(part.text))}<span class="text-muted-foreground">{part.text}</span>{:else}{part.text}{/if}
		{:else if part.kind === 'value'}
			<span class={[part.mono && 'font-mono text-[0.92em]', part.warn && 'text-warning', part.tone === 'long' && 'text-long', part.tone === 'short' && 'text-short', part.unit && 'whitespace-nowrap']} title={part.title}
				>{part.text}{#if part.unit}<span class={plain ? 'text-muted-foreground' : undefined}>{` ${part.unit}`}</span>{/if}</span
			>
		{:else if part.kind === 'amount'}
			<AmountPart denom={part.denom} amount={part.amount} human={part.human} logo={!plain && !part.price} {plain} />
		{:else if part.kind === 'address'}
			<AddressPart address={part.address} />
		{:else if part.kind === 'subaccount'}
			<SubaccountPart id={part.id} />
		{:else if part.kind === 'market'}
			<MarketPart id={part.id} />
		{:else if part.kind === 'id'}
			<IdPart text={part.text} title={part.title} />
		{:else if part.kind === 'tx'}
			<a href={txPath(part.hash)} class={[LINK, 'font-mono text-[0.92em]']} title={part.hash}>{short(part.hash, 8, 6)}</a>
		{:else if part.kind === 'link'}
			<!-- Hrefs can come from the chain: only the app's own paths and http(s) links are links, anything else is text. -->
			{#if /^\/(?!\/)/.test(part.href)}
				<a href={part.href} class={LINK} title={part.title}><span class={part.warn ? 'text-warning' : undefined}>{part.text}</span></a>
			{:else if /^https?:\/\//i.test(part.href)}
				<a href={part.href} target="_blank" rel="noopener noreferrer" class={LINK}>
					{part.text}<ArrowUpRightIcon class="text-muted-foreground ml-0.5 inline size-3 align-[-0.1em]" aria-hidden="true" />
				</a>
			{:else}
				{part.text}
			{/if}
		{:else if part.kind === 'badge'}
			<!-- The negative margin keeps the 20px badge from making its line taller. -->
			<Badge tone={tones[part.tone ?? 'muted']} class="-my-0.5 align-middle">{part.text}</Badge>
		{:else if part.kind === 'code'}
			<span class="my-0.5 block"><CodeBlock text={part.text} label="text" class="max-h-72" /></span>
		{/if}
	{/each}
</span>
