<script lang="ts">
	// What a proposal does, in words anyone understands (the decoder's Plain): the headline, what it means, what changes
	// from what to what (laid out by plain/layout.ts; ten rows, then "Show all"), the facts, what happens if it
	// passes and if it doesn't (once ended, only what happened), what to be careful about while it can still be voted on, and
	// the terms it had to use.
	// Everything here is text: what the proposal wrote is never read as markup.
	// Props: plain (undefined while it's worked out), failed (the decoder threw), status (the proposal's).
	import InfoTip from '$lib/components/InfoTip.svelte'
	import More from '$lib/components/More.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import Section from '$lib/components/Section.svelte'
	import { accountUrl } from '$lib/injective/config'
	import { layout, type Block } from '../plain/layout'
	import type { Fact, Plain } from '../plain/types'
	import type { ProposalStatus } from '../types'

	let { plain, failed, status }: { plain: Plain | undefined; failed: boolean; status: ProposalStatus } = $props()

	const FIRST = 10
	const NAMES = 12
	let all = $state(false)
	const blocks = $derived(plain ? layout(plain.changes) : [])
	const count = $derived(blocks.reduce((n, b) => n + b.rows.length, 0))
	const long = $derived(count > FIRST || blocks.some((b) => (b.names?.length ?? 0) > NAMES))
	/** The first ten rows with their headings, or all of them. */
	const shown = $derived.by(() => {
		if (all) return blocks
		const first: Block[] = []
		let left = FIRST
		for (const b of blocks) {
			if (!left) break
			const rows = b.rows.slice(0, left)
			first.push({ ...b, rows })
			left -= rows.length
		}
		return first
	})
	const named = (names: string[]) => (all || names.length <= NAMES ? names.join(', ') : `${names.slice(0, NAMES).join(', ')} and ${names.length - NAMES} more`)
	/** What happened once it ended: the passed outcome, else why nothing changed. */
	const heading = $derived(status === 'passed' ? 'What changed' : status === 'rejected' || status === 'failed' ? 'What would have changed' : 'What changes')
	/** A shortened address stays on one line: browsers would break it after its "…". */
	const whole = (text: string) => text.replace(/(\w…)(?=\w)/g, '$1\u2060')
	const outcome = $derived(!plain ? undefined : status === 'passed' ? plain.ifPasses : status === 'rejected' || status === 'failed' ? plain.ifFails : undefined)
</script>

{#snippet side(f: Fact, of: 'label' | 'value')}
	{#if f.account?.of === of}
		<a href={accountUrl(f.account.address)} title={f.account.address} class={['hover:text-foreground underline-offset-2 hover:underline', f[of].includes('…') && 'font-mono text-xs']}>{f[of]}</a>
	{:else}{f[of]}{/if}
{/snippet}

<Section title="In plain words">
	{#if failed}
		<p class="text-muted-foreground px-3 py-2 leading-5">This proposal couldn’t be put in plain words.</p>
	{:else if !plain}
		<div class="flex flex-col gap-1.5 px-3 py-2.5" aria-busy="true" aria-label="Loading">
			<div class="flex h-5 items-center"><span class="skeleton block h-3.5 w-4/5 max-w-full rounded"></span></div>
			<div class="flex h-5 items-center"><span class="skeleton block h-3 w-3/5 max-w-full rounded"></span></div>
			<div class="flex h-5 items-center"><span class="skeleton block h-3 w-2/5 max-w-full rounded"></span></div>
		</div>
	{:else}
		<div class="flex flex-col gap-1.5 px-3 py-2.5">
			<p class="line-clamp-3 text-[15px] leading-5 font-medium [overflow-wrap:anywhere]">{whole(plain.headline)}</p>
			{#each plain.meaning as line, i (i)}
				<p class="text-muted-foreground leading-5">{whole(line)}</p>
			{/each}
		</div>

		{#if plain.changes.length}
			<div class="bg-band flex h-8 items-center gap-1.5 border-y px-3 text-xs">
				<span class="font-medium">{heading}</span>
				{#if count > 1}<span class="text-muted-foreground tabular-nums">{count}</span>{/if}
			</div>
			{#each shown as b, i (i)}
				{#if b.names || b.setting}
					<div class={['text-muted-foreground flex items-center gap-1.5 px-3 pt-2 pb-0.5 text-xs leading-4', i > 0 && 'border-t']}>
						<span class="min-w-0 [overflow-wrap:anywhere]">{b.setting?.what ?? named(b.names ?? [])}{#if b.kind}&nbsp;({b.kind}){/if}</span>
						{#if b.setting?.why}<InfoTip text={b.setting.why} label="About {b.setting.what}" />{/if}
					</div>
				{/if}
				{#each b.rows as c, j (j)}
					<div class={['flex min-h-9 items-center gap-4 px-3 py-1.5 leading-4', (j > 0 || (i > 0 && !b.names && !b.setting)) && 'border-t']}>
						<span class="flex min-w-0 flex-1 items-center gap-1.5">
							<span class="min-w-0 [overflow-wrap:anywhere]">{c.what}</span>
							{#if c.why}<InfoTip text={c.why} label="About {c.what}" />{/if}
						</span>
						<span class="flex max-w-[60%] min-w-0 flex-wrap items-center justify-end gap-x-1.5 text-right tabular-nums [overflow-wrap:anywhere]">
							{#if c.from !== undefined}<span class="text-muted-foreground">{whole(c.from)}</span><span class="text-muted-foreground" aria-label="to">→</span>{/if}
							<span>{whole(c.to)}</span>
						</span>
					</div>
				{/each}
			{/each}
			{#if long}
				<More label={all ? 'Show less' : count > FIRST ? `Show all ${count}` : 'Show all'} aria-expanded={all} onclick={() => (all = !all)} />
			{/if}
		{/if}

		{#if plain.facts.length}
			<dl class={['rows px-3 py-2.5', plain.changes.length && !long && 'border-t']}>
				{#each plain.facts as f, i (i)}
					<div>
						<dt>{@render side(f, 'label')}</dt>
						<dd class="[overflow-wrap:anywhere]" title={f.title}>{@render side(f, 'value')}</dd>
					</div>
				{/each}
			</dl>
		{/if}

		<div class="@container flex flex-col gap-2 border-t p-3">
			{#if outcome}
				<div class="tile px-3 py-2.5 leading-5">
					<p class="text-muted-foreground text-xs leading-4">What happened</p>
					<p>{outcome}</p>
				</div>
			{:else}
				<div class="grid gap-2 @min-[28rem]:grid-cols-2">
					<div class="tile px-3 py-2.5 leading-5">
						<p class="text-muted-foreground text-xs leading-4">If it passes</p>
						<p>{plain.ifPasses}</p>
					</div>
					<div class="tile px-3 py-2.5 leading-5">
						<p class="text-muted-foreground text-xs leading-4">If it doesn’t</p>
						<p>{plain.ifFails}</p>
					</div>
				</div>
			{/if}
			{#if plain.careful && !outcome}<Notice tone="warning">{plain.careful}</Notice>{/if}
			{#if !plain.complete}<Notice>Some parts are only in the technical details below.</Notice>{/if}
		</div>

		{#if plain.words.length}
			<dl class="flex flex-col gap-1 border-t px-3 py-2.5 text-xs leading-4">
				{#each plain.words as w (w.word)}
					<div><dt class="mr-1.5 inline font-medium">{w.word}</dt><dd class="text-muted-foreground inline">{w.means}</dd></div>
				{/each}
			</dl>
		{/if}
	{/if}
</Section>
