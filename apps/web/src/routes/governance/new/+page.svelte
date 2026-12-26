<script lang="ts">
	import { onMount } from 'svelte'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import LoadError from '$lib/components/LoadError.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fetchGovParams } from '$lib/features/governance/api'
	import InstantSpotLaunchForm from '$lib/features/governance/create/InstantSpotLaunchForm.svelte'
	import PerpLaunchForm from '$lib/features/governance/create/PerpLaunchForm.svelte'
	import SpotLaunchForm from '$lib/features/governance/create/SpotLaunchForm.svelte'
	import TextProposalForm from '$lib/features/governance/create/TextProposalForm.svelte'
	import type { GovParams } from '$lib/features/governance/types'

	// /governance/new: submit a proposal of one of the kinds Injective Hub offers. The kind is in the URL (?type=spot,
	// perp, instant; text when absent), and each kind is a whole form with its own submit button.
	const TYPES = [
		{ value: 'text', label: 'Text', note: 'A statement or request; it changes nothing on chain by itself.' },
		{ value: 'spot', label: 'Spot market', note: 'Ask stakers to list a spot market.' },
		{ value: 'perp', label: 'Perpetual market', note: 'Ask stakers to list a perpetual futures market.' },
		{ value: 'instant', label: 'Instant listing', note: 'List a spot market at once for a fee, without a vote.' },
	]

	const type = $derived(TYPES.find((t) => t.value === page.url.searchParams.get('type')) ?? TYPES[0])

	function choose(next: string) {
		const url = new URL(page.url.href)
		if (next === 'text') url.searchParams.delete('type')
		else url.searchParams.set('type', next)
		void goto(url, { replace: true, reset: false })
	}

	/** Gov parameters for a proposal's form (deposits, periods); undefined while loading, null when they couldn't be. */
	let params = $state<GovParams | null>()

	async function load() {
		params = undefined
		params = await fetchGovParams().catch(() => null)
	}
	onMount(() => void load())
</script>

<svelte:head><title>New proposal · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-2xl">
	<PageHeader title="New proposal" back={{ href: '/governance', label: 'Governance' }}>
		{#snippet actions()}
			<!-- Columns as wide as their labels (not equal); on a phone it wraps under the title, and scrolls sideways if it must. -->
			<SegmentedTabs
				value={type.value}
				options={TYPES}
				label="Proposal type"
				size="sm"
				class="max-w-full auto-cols-auto overflow-x-auto [scrollbar-width:none]"
				onchange={choose}
			/>
		{/snippet}
	</PageHeader>
	<p class="text-muted-foreground mb-2.5 text-xs leading-4">{type.note}</p>

	{#if params === null && type.value !== 'instant'}<LoadError what="the governance parameters" onretry={load} class="surface mb-3" />{/if}

	{#if type.value === 'spot'}
		<SpotLaunchForm {params} />
	{:else if type.value === 'perp'}
		<PerpLaunchForm {params} />
	{:else if type.value === 'instant'}
		<InstantSpotLaunchForm />
	{:else}
		<TextProposalForm {params} />
	{/if}
</div>
