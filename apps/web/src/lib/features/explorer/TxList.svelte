<script lang="ts">
	import TxsIcon from '$lib/icons/file-list-3-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fmtDay } from '$lib/dates'
	import { PAGE_SIZE, type TxPager } from './pager.svelte'
	import TxTable from './TxTable.svelte'

	// An account's transactions: the pager's list, a page more at a time. A list that looks back through time (an EVM
	// contract's, from the node's logs) may have nothing yet and more to look through: it says since when, and looks
	// further back on demand.
	// Props: pager, now (ms), account (inj1…: whose list it is), title? ("" for none: it is inside another box, whose tab
	// says it, so it has no Section of its own), count?, rows? (skeleton rows while the first page loads; default a page),
	// token? (the list is a token's own: see TxTable).
	interface Props {
		pager: TxPager
		now: number
		account: string
		title?: string
		count?: number
		rows?: number
		token?: string
	}
	let { pager, now, account, title = 'Transactions', count, rows = PAGE_SIZE, token }: Props = $props()

	const next = () => void pager.next()
</script>

{#snippet content()}
	{#if pager.error && !pager.items}
		<LoadError what="the transactions" error={pager.error} onretry={next} />
	{:else if pager.items && !pager.items.length && pager.more}
		<p class="text-muted-foreground flex h-9 items-center px-3">{pager.since ? `Nothing since ${fmtDay(pager.since)}.` : 'Nothing yet.'}</p>
		<More label="Look further back" loading={pager.loading} error={pager.error} onclick={next} />
	{:else if pager.items && !pager.items.length}
		<EmptyState title="No transactions" icon={TxsIcon} />
	{:else}
		<TxTable txs={pager.items} {now} mode="account" {account} {rows} {token} />
		{#if pager.more || (pager.error && pager.items)}<More loading={pager.loading} error={pager.error} onclick={next} />{/if}
	{/if}
{/snippet}

{#if title}
	<Section {title} {count}>{@render content()}</Section>
{:else}
	{@render content()}
{/if}
