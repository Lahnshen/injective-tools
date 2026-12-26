<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import PrivacyText from '$lib/features/terms/PrivacyText.svelte'

	// Like the terms, it can be read before they're accepted. The date is that of the text's last change.
</script>

<svelte:head><title>Privacy policy · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-2xl">
	<PageHeader title="Privacy policy" subtitle="Last updated December 26, 2026" />
	<Card bodyClass="py-2.5"><PrivacyText /></Card>
</div>
