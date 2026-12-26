<script lang="ts">
	// What a proposal does: each of its messages in words, by the explorer's describers (as a message outside any
	// transaction), or its raw fields when no describer knows its type. Several are rows, as a transaction's are, open when
	// they're few; an only one shows its action just when it has no sentence. "Show JSON" shows the raw messages instead,
	// every long string cut short: a proposal can carry megabytes of contract code.
	// It's the technical details under the proposal in plain words: closed at first, it opens in place, and only then
	// describes the messages.
	// Props: messages (the LCD's, '@type' plus fields), title (the proposal's: a message that carries the same one doesn't
	// say it again), failed? (why the chain couldn't run them, in its words), bind:open?.
	import { untrack } from 'svelte'
	import Notice from '$lib/components/Notice.svelte'
	import Section from '$lib/components/Section.svelte'
	import { Button } from '$lib/components/ui/button'
	import DescriptionView, { hasBody, sentenceOf } from '$lib/features/explorer/DescriptionView.svelte'
	import { describe, fromAny, labelOf, standaloneContext } from '$lib/features/explorer/describe/registry'
	import { untitled } from '$lib/features/explorer/describe/parts'
	import type { AnyMsg, Description } from '$lib/features/explorer/describe/types'
	import { coinDenoms } from '$lib/features/explorer/fields'
	import Fields from '$lib/features/explorer/Fields.svelte'
	import MessageRow from '$lib/features/explorer/MessageRow.svelte'
	import { resolveTokens } from '$lib/tokens/tokens.svelte'

	let { messages, title, failed, open = $bindable(false) }: { messages: Record<string, unknown>[]; title: string; failed?: string; open?: boolean } = $props()

	const msgs = $derived(messages.map(fromAny).filter((m): m is AnyMsg => !!m))
	/** No messages, or only legacy text contents (proposals from before gov v1): nothing runs on chain. */
	const textOnly = $derived(msgs.every((m) => isLegacyText(m)))

	function isLegacyText(m: AnyMsg): boolean {
		const content = m.value.content
		const type = content && typeof content === 'object' ? (content as Record<string, unknown>)['@type'] : undefined
		return m.type === 'cosmos.gov.v1.MsgExecLegacyContent' && typeof type === 'string' && type.endsWith('.TextProposal')
	}

	/** Every message in words: undefined while the describers run (they look up tokens, markets, contracts…). */
	let descriptions = $state.raw<Description[]>()
	$effect(() => {
		if (!open) return
		const current = msgs
		let live = true
		descriptions = undefined
		// untrack: a describer reading app state (the token list) must not make this effect describe everything again.
		untrack(() => Promise.all(current.map((m) => describe(m, standaloneContext())))).then(
			(list) => live && (descriptions = list),
			() => live && (descriptions = current.map((m) => ({ title: labelOf(m), summary: [], generic: true }))),
		)
		return () => (live = false)
	})

	// Tokens the registry doesn't know yet (a new factory denom…) are looked up, so their amounts get the right decimals.
	$effect(() => {
		if (open) void resolveTokens([...coinDenoms(messages)])
	})

	const FEW = 3
	let opened = $state<Record<number, boolean>>({})
	let raw = $state(false)
	const LONG = 200
	const json = $derived(
		JSON.stringify(
			messages,
			(_, v: unknown) => (typeof v === 'string' && v.length > LONG ? `${v.slice(0, 64)}… (${v.length.toLocaleString('en-US')} characters)` : v),
			2,
		),
	)
</script>

<Section title="Technical details">
	{#snippet actions()}
		{#if open && messages.length}
			<Button variant="ghost" size="xs" class="text-muted-foreground" aria-pressed={raw} onclick={() => (raw = !raw)}>{raw ? 'Hide JSON' : 'Show JSON'}</Button>
		{/if}
		<Button variant="ghost" size="xs" class="text-muted-foreground -mr-2" aria-expanded={open} aria-controls="technical-details" onclick={() => (open = !open)}>{open ? 'Hide' : 'Show'}</Button>
	{/snippet}
	<div id="technical-details" class="contents">
	{#if open && failed}<div class="border-b p-3"><Notice tone="destructive" class="[overflow-wrap:anywhere]">{failed}</Notice></div>{/if}
	{#if !open}
		<button type="button" class="text-muted-foreground hover:bg-foreground/[0.04] flex h-9 w-full items-center px-3 text-left text-xs" onclick={() => (open = true)}>
			{textOnly ? 'No messages: a text proposal' : msgs.length === 1 ? 'One message, as the chain runs it' : `${msgs.length} messages, as the chain runs them`}
		</button>
	{:else if raw}
		<pre class="max-h-96 overflow-auto px-3 py-2.5 font-mono text-[11px] leading-4 whitespace-pre-wrap [overflow-wrap:anywhere]">{json}</pre>
	{:else if textOnly}
		<p class="text-muted-foreground px-3 py-2 leading-5">A text proposal: it changes nothing on chain by itself.</p>
	{:else if msgs.length > 1}
		{#each msgs as msg, i (i)}
			<MessageRow message={msg} index={i} description={descriptions?.[i] && untitled(descriptions[i], title)} bind:open={() => opened[i] ?? msgs.length <= FEW, (v) => (opened[i] = v)} />
		{/each}
	{:else}
		{@const [msg] = msgs}
		{@const description = descriptions?.[0] && untitled(descriptions[0], title)}
		{#if !description}
			<div class="flex flex-col gap-2 px-3 py-3" aria-busy="true" aria-label="Loading">
				{#each ['w-72', 'w-56', 'w-48'] as width (width)}
					<div class="flex h-5 items-center"><span class={['skeleton block h-3.5 max-w-full rounded', width]}></span></div>
				{/each}
			</div>
		{:else}
			{#if description.generic || !sentenceOf(description).length}
				<p class={['px-3 pt-2.5 leading-5', !description.generic && !hasBody(description) && 'pb-2.5']} title={msg.type}>{description.title}</p>
			{/if}
			{#if description.generic}
				<div class="@container px-3 py-2.5"><Fields value={msg.value} /></div>
			{:else if hasBody(description)}
				<DescriptionView {description} />
			{/if}
		{/if}
	{/if}
	</div>
</Section>
