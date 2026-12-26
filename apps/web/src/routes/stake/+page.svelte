<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import LiquidStaking from '$lib/features/liquid/LiquidStaking.svelte'
	import NativeStaking from '$lib/features/stake/components/NativeStaking.svelte'

	// /stake: staking with validators, and liquid staking (?view=liquid; older links say ?tab=liquid).
	const VIEWS = [
		{ value: 'validators', label: 'Validators' },
		{ value: 'liquid', label: 'Liquid staking' },
	]

	const params = $derived(page.url.searchParams)
	const view = $derived(params.get('view') === 'liquid' || params.get('tab') === 'liquid' ? 'liquid' : 'validators')

	function choose(next: string) {
		const url = new URL(page.url.href)
		url.searchParams.delete('tab')
		if (next === 'liquid') url.searchParams.set('view', 'liquid')
		else url.searchParams.delete('view')
		void goto(url, { replace: true, reset: false })
	}
</script>

<svelte:head><title>Stake · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title="Stake">
		{#snippet actions()}<SegmentedTabs value={view} options={VIEWS} label="Staking" size="sm" onchange={choose} />{/snippet}
	</PageHeader>

	{#if view === 'liquid'}
		<LiquidStaking />
	{:else}
		<NativeStaking />
	{/if}
</div>
