<script lang="ts">
	import More from '$lib/components/More.svelte'
	import { resource } from '$lib/resource.svelte'
	import { signaturesOf } from '../signatures'

	// The functions found in an unverified contract's bytecode, under "Functions" and their count: one per line, the name
	// in the text colour and its types muted, two columns where there is room; the ones nobody knows last, as their bare
	// selector. Names from the signature database; placeholders while they come. The first 40, then More.
	// Props: selectors (contract/selectors.ts).
	let { selectors }: { selectors: string[] } = $props()

	const FIRST = 40

	const names = resource(
		() => `explorer:fn-names:${selectors.join(',')}`,
		async () => (await signaturesOf({ functions: selectors })).functions,
	)
	let all = $state(false)

	/** Named ones by name, then the unknown ones as found. */
	const rows = $derived.by(() => {
		const known = names.value ?? {}
		const named = selectors.flatMap((s) => (known[s] ? [{ selector: s, signature: known[s] }] : [])).sort((a, b) => a.signature.localeCompare(b.signature))
		return [...named, ...selectors.filter((s) => !known[s]).map((selector) => ({ selector, signature: undefined }))]
	})
	const shown = $derived(all ? rows : rows.slice(0, FIRST))
	// Unknown names (or a failed lookup) show the selectors; only a lookup still going has placeholders.
	const loading = $derived(names.value === undefined && !names.error)
</script>

<section class="@container border-t">
	<h3 class="flex h-9 items-center gap-1.5 px-3 text-sm font-medium">
		Functions<span class="text-muted-foreground text-xs font-normal tabular-nums">{selectors.length}</span>
	</h3>
	<ul class="grid gap-x-6 px-3 pb-3 font-mono text-xs leading-5 @lg:grid-cols-2">
		{#each shown as row (row.selector)}
			<li class="min-w-0 truncate" title={row.signature ? `${row.signature} · ${row.selector}` : row.selector}>
				{#if loading}<span class="skeleton inline-block h-3 w-40 align-middle"></span>
				{:else if row.signature}
					{@const open = row.signature.indexOf('(')}
					{row.signature.slice(0, open)}<span class="text-muted-foreground">{row.signature.slice(open)}</span>
				{:else}<span class="text-muted-foreground">{row.selector}</span>{/if}
			</li>
		{/each}
	</ul>
	{#if rows.length > FIRST}
		<More label={all ? 'Show less' : `Show all ${rows.length}`} aria-expanded={all} onclick={() => (all = !all)} />
	{/if}
</section>
