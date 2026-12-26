<script lang="ts">
	import IconTile from '$lib/components/IconTile.svelte'
	import { untrack } from 'svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { resource } from '$lib/resource.svelte'
	import { accountTxs } from '../api'
	import { fromExplorer, labelOf, sentenceFor } from '../describe/registry'
	import { LINK, ROW_LINK, addressPath, txPath } from '../links'
	import { txIcon } from '../tx-icon'

	// "Also by this account": the signer's five newest other transactions (icon, what it is, age), and a link to all of
	// them. Nothing when it has no others. Props: account (inj1…), hash (this transaction: left out), now (ms).
	let { account, hash, now }: { account: string; hash: string; now: number } = $props()

	const COUNT = 5
	const list = resource(
		() => `explorer:also:${account}`,
		(signal) => accountTxs(account, 0, COUNT + 1, signal),
	)
	const others = $derived(list.value?.items.filter((t) => t.hash.toLowerCase() !== hash.toLowerCase()).slice(0, COUNT))
	const label = (types: { type: string; value: Record<string, unknown> }[] | null) => (types?.length ? labelOf(fromExplorer(types[0])) : 'Transaction')
	/** What each did, once it's worked out: "Claim holder fees" for what the label calls a contract call. */
	const titles = $state<Record<string, string | undefined>>({})
	$effect(() => {
		// untrack: a describer reading app state (the token list) must not make this effect run again.
		for (const t of others ?? []) untrack(() => sentenceFor(t, account)).then(({ title }) => (titles[t.hash] = title), () => {})
	})
</script>

{#snippet all()}<a href={addressPath(account)} class={[LINK, 'text-muted-foreground hover:text-foreground text-xs']}>All</a>{/snippet}

{#if !others || others.length}
	<Section title="Also by this account" actions={others?.length ? all : undefined}>
		{#if list.error && !others}
			<LoadError what="its transactions" error={list.error} onretry={() => list.refresh()} />
		{:else if !others}
			{#each { length: COUNT }, i (i)}
				<div class="flex h-9 items-center gap-2.5 border-b px-3 last:border-0"><span class="skeleton size-6 rounded-sm"></span><span class="skeleton h-3.5 w-36"></span></div>
			{/each}
		{:else}
			{#each others as t (t.hash)}
				{@const l = titles[t.hash] ?? label(t.messages)}
				<div class="hover:bg-foreground/[0.04] relative flex h-9 items-center gap-2.5 border-b px-3 last:border-0">
					<IconTile icon={txIcon(l, t.messages?.[0]?.type)} size="sm" />
					<a href={txPath(t.hash)} class={[ROW_LINK, 'min-w-0 flex-1 truncate']}>{l}</a>
					<span class="text-muted-foreground shrink-0 text-xs tabular-nums" title={fmtExactTime(t.block_unix_timestamp)}>{fmtAge(t.block_unix_timestamp, now)}</span>
				</div>
			{/each}
		{/if}
	</Section>
{/if}
