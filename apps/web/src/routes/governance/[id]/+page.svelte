<script lang="ts">
	// One proposal: what it does in plain words, what the proposer wrote, the technical details, how the vote stands and
	// when it ends. While it is active its figures stay live: the tally every 30 s while voting, the whole proposal every
	// 2 min (and at once after a vote or deposit). The plain words are worked out once per proposal and status.
	import GovernmentIcon from '$lib/icons/government-line.svelte'
	import { untrack } from 'svelte'
	import PlainWords from '$lib/features/governance/components/PlainWords.svelte'
	import type { Plain } from '$lib/features/governance/plain/types'
	import { page } from '$app/state'
	import Card from '$lib/components/Card.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Skeleton from '$lib/components/Skeleton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fetchGovParams, fetchProposal, fetchTally } from '$lib/features/governance/api'
	import DepositPanel from '$lib/features/governance/components/DepositPanel.svelte'
	import Markdown from '$lib/features/governance/components/Markdown.svelte'
	import Participants from '$lib/features/governance/components/Participants.svelte'
	import ProposalHeader from '$lib/features/governance/components/ProposalHeader.svelte'
	import ProposalMessages from '$lib/features/governance/components/ProposalMessages.svelte'
	import Results from '$lib/features/governance/components/Results.svelte'
	import Timeline from '$lib/features/governance/components/Timeline.svelte'
	import VotePanel from '$lib/features/governance/components/VotePanel.svelte'
	import { isActive } from '$lib/features/governance/status'
	import type { GovParams, Proposal } from '$lib/features/governance/types'

	type View = { kind: 'loading' } | { kind: 'ready'; proposal: Proposal } | { kind: 'missing' } | { kind: 'error'; message: string }

	const TALLY_EVERY = 30_000
	const RELOAD_EVERY = 120_000

	/** The id in the URL: a positive integer, else undefined (not found). */
	const id = $derived.by(() => {
		const text = page.params.id ?? ''
		return /^\d{1,12}$/.test(text) && Number(text) > 0 ? Number(text) : undefined
	})
	let view = $state.raw<View>({ kind: 'loading' })
	let params = $state.raw<GovParams>()
	let attempt = $state(0)
	/** Aborts the current id's requests when the id changes or the page closes. */
	let controller: AbortController | undefined

	$effect(() => {
		const current = id
		void attempt
		const ctrl = new AbortController()
		controller = ctrl
		untrack(() => {
			view = { kind: 'loading' }
			if (current) void load(current, ctrl.signal)
		})
		return () => ctrl.abort()
	})

	async function load(current: number, signal: AbortSignal) {
		// The rules (thresholds, bonded INJ) are optional: the page shows without them.
		void fetchGovParams({ signal }).then(
			(p) => (params = p),
			() => {},
		)
		try {
			const proposal = await fetchProposal(current, { signal })
			view = proposal ? { kind: 'ready', proposal } : { kind: 'missing' }
		} catch (err) {
			if (!signal.aborted) view = { kind: 'error', message: err instanceof Error ? err.message : 'The request failed.' }
		}
	}

	/** Reads the proposal again without the loading state; a failure keeps what the page shows. */
	async function reload() {
		const current = id
		const signal = controller?.signal
		if (!current || !signal || signal.aborted) return
		try {
			const proposal = await fetchProposal(current, { signal })
			if (signal.aborted) return
			view = proposal ? { kind: 'ready', proposal } : { kind: 'missing' }
		} catch {
			// Kept as it was: the next refresh tries again.
		}
	}

	async function refreshTally() {
		const current = id
		const signal = controller?.signal
		if (!current || !signal || signal.aborted) return
		try {
			const tally = await fetchTally(current, { signal })
			if (view.kind === 'ready' && view.proposal.id === current && view.proposal.status === 'voting') {
				view = { kind: 'ready', proposal: { ...view.proposal, tally } }
			}
		} catch {
			// Kept as it was.
		}
	}

	const proposal = $derived(view.kind === 'ready' ? view.proposal : undefined)
	const status = $derived(proposal?.status)

	// Live while active: timers run only while the tab is visible, and catch up when it shows again.
	$effect(() => {
		if (!status || !isActive(status)) return
		const voting = status === 'voting'
		const timers = [setInterval(() => !document.hidden && reload(), RELOAD_EVERY)]
		if (voting) timers.push(setInterval(() => !document.hidden && refreshTally(), TALLY_EVERY))
		const onVisible = () => !document.hidden && reload()
		document.addEventListener('visibilitychange', onVisible)
		return () => {
			timers.forEach(clearInterval)
			document.removeEventListener('visibilitychange', onVisible)
		}
	})

	// The description, collapsed when it is long.
	const COLLAPSED = 320
	let expanded = $state(false)
	let textHeight = $state(0)
	let description = $state<HTMLElement>()
	const long = $derived(textHeight > COLLAPSED + 80)
	$effect(() => {
		void id
		expanded = false
	})

	function toggleDescription() {
		expanded = !expanded
		// Collapsing a long text: bring its top back into view rather than leave the reader far below it.
		if (!expanded && description && description.getBoundingClientRect().top < 0) description.scrollIntoView({ block: 'start' })
	}

	// In plain words: the decoder and what it reads load only here. When it throws, the technical details open instead.
	let plain = $state.raw<Plain>()
	let plainFailed = $state(false)
	let technicalOpen = $state(false)
	const plainKey = $derived(proposal ? `${proposal.id}:${proposal.status}` : '')
	$effect(() => {
		void id
		technicalOpen = false
	})
	$effect(() => {
		if (!plainKey) return
		const current = untrack(() => proposal)
		if (!current) return
		let live = true
		plain = undefined
		plainFailed = false
		Promise.all([import('$lib/features/governance/plain/plain'), import('$lib/features/governance/plain/env')])
			.then(([{ plainOf }, { realEnv }]) => plainOf(current, realEnv))
			.then(
				(result) => live && (plain = result),
				() => {
					if (!live) return
					plainFailed = true
					technicalOpen = true
				},
			)
		return () => (live = false)
	})

	const metadata = $derived(proposal ? proposal.metadata.trim() : '')
	const metadataUrl = $derived(/^https?:\/\/\S+$/i.test(metadata) ? metadata : undefined)
</script>

<svelte:head><title>{id ? `Proposal #${id}` : 'Proposal'} · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	{#if proposal}
		<PageHeader title="Proposal #{proposal.id}" back={{ href: '/governance', label: 'Governance' }} />
		<ProposalHeader {proposal} />
	{:else if id && view.kind === 'loading'}
		<PageHeader title="Proposal #{id}" back={{ href: '/governance', label: 'Governance' }} />
		<div class="mb-1 flex h-6 items-center" aria-busy="true" aria-label="Loading"><span class="skeleton h-4 w-[28rem] max-w-full rounded"></span></div>
		<div class="mb-3 flex h-5 items-center" aria-hidden="true"><span class="skeleton h-3 w-72 max-w-full rounded"></span></div>
	{:else}
		<PageHeader title={id ? `Proposal #${id}` : 'Proposal'} back={{ href: '/governance', label: 'Governance' }} />
	{/if}

	{#if !id || view.kind === 'missing'}
		<Section>
			<EmptyState title="Proposal not found" icon={GovernmentIcon}>
				{#snippet action()}<Button href="/governance" variant="outline" size="sm">All proposals</Button>{/snippet}
			</EmptyState>
		</Section>
	{:else if view.kind === 'error'}
		<Section><LoadError what="this proposal" error={view.message} onretry={() => attempt++} /></Section>
	{:else if view.kind === 'loading'}
		<div class="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]" aria-hidden="true">
			<div class="flex min-w-0 flex-col gap-3 max-lg:contents">
				<Card title="In plain words"><Skeleton rows={4} height={14} class="gap-1.5" /></Card>
				<Card title="In the proposer’s words" class="max-lg:order-2"><Skeleton rows={6} height={14} class="gap-1.5" /></Card>
			</div>
			<div class="flex min-w-0 flex-col gap-3 max-lg:order-1">
				<Card title="Results"><Skeleton rows={5} height={16} class="gap-3" /></Card>
				<Card title="Timeline"><Skeleton rows={3} height={16} class="gap-3" /></Card>
			</div>
		</div>
	{:else if proposal}
		<!-- Two columns from `lg`. One below: what it does, then the vote and how it stands, then everything else. -->
		<div class="grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<div class="flex min-w-0 flex-col gap-3 max-lg:contents">
				<PlainWords {plain} failed={plainFailed} status={proposal.status} />
				<div bind:this={description} class="min-w-0 max-lg:order-2">
					<Section title="In the proposer’s words">
						<div class="px-3 py-2.5">
							{#if proposal.summary}
								<div class={['min-w-0', long && !expanded && 'max-h-80 overflow-hidden [mask-image:linear-gradient(to_bottom,black_75%,transparent)]']}>
									<div bind:clientHeight={textHeight}><Markdown text={proposal.summary} /></div>
								</div>
							{:else}
								<p class="text-muted-foreground">No description</p>
							{/if}
							{#if metadata && metadata !== '.'}
								<p class="text-muted-foreground mt-3 truncate text-xs" title={metadata}>
									Metadata: {#if metadataUrl}<a href={metadataUrl} target="_blank" rel="noopener noreferrer nofollow" class="text-foreground underline-offset-2 hover:underline">{metadata}</a>{:else}{metadata}{/if}
								</p>
							{/if}
						</div>
						{#if proposal.summary && long}<More label={expanded ? 'Show less' : 'Show more'} aria-expanded={expanded} onclick={toggleDescription} />{/if}
					</Section>
				</div>
				<div class="flex min-w-0 flex-col gap-3 max-lg:order-3">
					<ProposalMessages messages={proposal.messages} title={proposal.title} failed={proposal.status === 'failed' ? proposal.failedReason : undefined} bind:open={technicalOpen} />
					{#if isActive(proposal.status)}<Participants {proposal} />{/if}
				</div>
			</div>
			<div class="flex min-w-0 flex-col gap-3 max-lg:order-1">
				{#if proposal.status === 'voting'}
					<VotePanel {proposal} onchange={reload} />
				{:else if proposal.status === 'deposit'}
					<DepositPanel {proposal} {params} onchange={reload} />
				{/if}
				{#if proposal.status !== 'deposit'}<Results {proposal} {params} />{/if}
				<Timeline {proposal} />
			</div>
		</div>
	{/if}
</div>
