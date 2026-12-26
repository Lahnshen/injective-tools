<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { UPDATED } from '$lib/features/terms/accepted'
	import AcceptTerms from '$lib/features/terms/AcceptTerms.svelte'
	import { terms } from '$lib/features/terms/terms.svelte'
	import TermsText from '$lib/features/terms/TermsText.svelte'

	// It opens before the terms are accepted; they can be accepted at its end.
	const updated = new Date(UPDATED).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
</script>

<svelte:head><title>Terms of use · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-2xl">
	<PageHeader title="Terms of use" subtitle="Last updated {updated}" />
	<Card bodyClass="py-2.5">
		<TermsText />
		<div class="-mx-3 mt-3 border-t px-3">
			{#if terms.acceptedAt}
				<p class="text-muted-foreground pt-2.5 text-xs leading-4" title={fmtExactTime(terms.acceptedAt)}>You accepted these terms on {fmtDayTime(terms.acceptedAt)}.</p>
			{:else}
				<AcceptTerms class="pt-3 pb-0.5" />
			{/if}
		</div>
	</Card>
	<!-- What their licences ask for: the build lists all of them (vite.config.ts), and the charts want a word and a link. -->
	<p class="text-muted-foreground px-3 pt-2.5 text-xs leading-4 [&>a]:underline [&>a]:underline-offset-2 [&>a]:hover:text-foreground">
		Built with <a href="/licenses.txt" target="_blank">open-source software</a>. Charts by TradingView Lightweight Charts™, © 2025
		<a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">TradingView, Inc.</a>
	</p>
</div>
