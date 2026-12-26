<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fetchCreated } from '$lib/features/create-token/chain'
	import CreateForm from '$lib/features/create-token/components/CreateForm.svelte'
	import Yours from '$lib/features/create-token/components/Yours.svelte'
	import { resource } from '$lib/resource.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'

	// /create-token: make a token with Injective's TokenFactory (Create), and manage the ones this account made
	// (?tab=yours).
	const tab = $derived(page.url.searchParams.get('tab') === 'yours' ? 'yours' : 'create')

	// The denoms this account made: Yours lists them, Create keeps their subdenoms from being used again.
	const created = resource(
		() => (wallet.injectiveAddress ? `create-token:created:${wallet.injectiveAddress}` : undefined),
		(signal) => fetchCreated(wallet.injectiveAddress!, signal),
	)

	const tabs = $derived([
		{ value: 'create', label: 'Create' },
		{ value: 'yours', label: 'Yours', count: created.value?.length || undefined },
	])

	function choose(next: string) {
		const url = new URL(page.url.href)
		if (next === 'yours') url.searchParams.set('tab', 'yours')
		else url.searchParams.delete('tab')
		void goto(url, { replace: true, reset: false })
	}
</script>

<svelte:head><title>Create token · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-4xl">
	<PageHeader title="Create token">
		{#snippet actions()}<SegmentedTabs value={tab} options={tabs} label="Create token" size="sm" onchange={choose} />{/snippet}
	</PageHeader>

	{#if tab === 'yours'}
		<Yours created={created.value} error={created.error} loading={created.loading} onretry={() => created.refresh()} oncreate={() => choose('create')} />
	{:else}
		<CreateForm created={created.value} oncreated={() => created.refresh()} />
	{/if}
</div>
