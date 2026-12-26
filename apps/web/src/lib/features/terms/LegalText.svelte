<script lang="ts">
	import type { Snippet } from 'svelte'

	// The look of a long text (the terms, the privacy policy): plain sections, each with an h2, in it.
	let { children }: { children: Snippet } = $props()
</script>

<article>{@render children()}</article>

<style>
	article {
		font-size: 13px;
		line-height: 1.25rem;
	}
	article :global(section) {
		margin-top: 1rem;
	}
	article :global(h2) {
		font-size: 14px;
		font-weight: 500;
		line-height: 1.25rem;
		margin-bottom: 0.25rem;
	}
	article :global(:is(p, li)) {
		color: color-mix(in oklch, var(--foreground), var(--muted-foreground) 35%);
	}
	article :global(p + p),
	article :global(ul + p) {
		margin-top: 0.5rem;
	}
	article :global(a) {
		color: var(--foreground);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	article :global(strong) {
		color: var(--foreground);
		font-weight: 500;
	}
	article :global(ul) {
		list-style: disc;
		margin-top: 0.375rem;
		padding-left: 1.125rem;
		display: grid;
		gap: 0.25rem;
	}
</style>
