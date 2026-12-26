<script lang="ts" generics="T">
	import { untrack, type Component, type Snippet } from 'svelte'
	import type { SVGAttributes } from 'svelte/elements'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import type { BsPager } from './pager.svelte'

	// One Blockscout list on an address page, inside the page's tabs box (no box of its own): starts the pager when shown,
	// then its table (children: it draws skeleton rows while pager.items is undefined), a page more at a time.
	// Props: pager, what (its rows: "token transfers"), icon (what the empty list would hold), children.
	interface Props {
		pager: BsPager<T>
		what: string
		icon: Component<SVGAttributes<SVGSVGElement>>
		children: Snippet
	}
	let { pager, what, icon, children }: Props = $props()

	$effect(() => {
		const current = pager
		untrack(() => current.start())
	})

	const next = () => void pager.next()
</script>

{#if pager.error && !pager.items}
	<LoadError what="the {what}" error={pager.error} onretry={next} />
{:else if pager.items && !pager.items.length}
	<EmptyState title="No {what}" {icon} />
{:else}
	{@render children()}
	{#if pager.more || (pager.error && pager.items)}<More loading={pager.loading} error={pager.error} onclick={next} />{/if}
{/if}
