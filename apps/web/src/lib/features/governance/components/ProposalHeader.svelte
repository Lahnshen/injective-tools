<script lang="ts">
	// The top of a proposal's page, under the bar ("Governance / Proposal #725"): its title, then a line with its status,
	// what it does, 'Expedited', when and by whom it was submitted. Props: proposal.
	import Address from '$lib/components/Address.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import { fmtDay } from '$lib/dates'
	import { addressPath } from '$lib/features/explorer/links'
	import { kindOf } from '../kind'
	import { plainKind } from '../plain/kind'
	import type { Proposal, ProposalStatus } from '../types'

	let { proposal }: { proposal: Proposal } = $props()

	const STATUS: Record<ProposalStatus, { label: string; tone: 'neutral' | 'warning' | 'success' | 'destructive' }> = {
		voting: { label: 'Voting', tone: 'neutral' },
		deposit: { label: 'Deposit', tone: 'warning' },
		passed: { label: 'Passed', tone: 'success' },
		rejected: { label: 'Rejected', tone: 'neutral' },
		failed: { label: 'Failed', tone: 'destructive' },
	}
	const status = $derived(STATUS[proposal.status])
</script>

<h2 class="text-[17px] leading-6 font-medium [overflow-wrap:anywhere]">{proposal.title || 'Untitled proposal'}</h2>
<p class="text-muted-foreground mt-1 mb-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5">
	<Badge tone={status.tone}>{status.label}</Badge>
	<span>{plainKind(proposal.types, (t) => kindOf([t])).short}</span>
	{#if proposal.expedited}<span title="Shorter voting period, higher threshold">Expedited</span>{/if}
	<span class="inline-flex min-w-0 items-center gap-1">
		Submitted {fmtDay(proposal.submitTime)}
		{#if proposal.proposer}by <Address address={proposal.proposer} explorer={addressPath(proposal.proposer)} />{/if}
	</span>
</p>
