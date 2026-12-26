<script lang="ts">
	import { page } from '$app/state'
	import CompassIcon from '$lib/icons/compass-3-line.svelte'
	import ErrorIcon from '$lib/icons/error-warning-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import { Button } from '$lib/components/ui/button'

	// Unknown addresses and load errors, inside the app shell (the root layout's sidebar stays): a box in the middle.
	const missing = $derived(page.status === 404)
	const title = $derived(missing ? 'Page not found' : 'Something went wrong')
</script>

<svelte:head><title>{title} · Injective Tools</title></svelte:head>

<div class="surface mx-auto mt-16 w-full max-w-md">
	<EmptyState {title} icon={missing ? CompassIcon : ErrorIcon} body={missing ? undefined : page.error?.message} class="py-12">
		{#snippet action()}<Button href="/" size="sm" variant="outline">Go to Portfolio</Button>{/snippet}
	</EmptyState>
</div>
