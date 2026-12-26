<script lang="ts">
	// When a proposal was submitted, when its deposit period ends (or when voting started) and when voting ends or ended,
	// as steps: done or still ahead, each with its date, and on the right how long until a step still ahead. Steps that
	// never happened are left out. Props: proposal.
	import Card from '$lib/components/Card.svelte'
	import Steps from '$lib/components/Steps.svelte'
	import { fmtDayTime, fmtExactTime, fmtLeft } from '$lib/dates'
	import { clock } from '$lib/features/explorer/clock.svelte'
	import type { Proposal } from '../types'

	let { proposal }: { proposal: Proposal } = $props()

	const time = clock()

	const steps = $derived.by(() => {
		const out = [{ label: 'Submitted', at: Date.parse(proposal.submitTime) }]
		if (proposal.votingStartTime) out.push({ label: 'Voting started', at: Date.parse(proposal.votingStartTime) })
		else if (proposal.status === 'deposit') out.push({ label: 'Deposit ends', at: Date.parse(proposal.depositEndTime) })
		if (proposal.votingEndTime) {
			const at = Date.parse(proposal.votingEndTime)
			out.push({ label: at > time.now ? 'Voting ends' : 'Voting ended', at })
		}
		return out.filter((s) => Number.isFinite(s.at))
	})
</script>

<Card title="Timeline" bodyClass="px-0 pt-3 pb-2">
	<Steps label="Timeline" steps={steps.map((step) => ({ label: step.label, state: step.at > time.now ? 'todo' : 'done', sub: fmtDayTime(step.at), title: fmtExactTime(step.at), at: step.at }))}>
		{#snippet end(step)}{#if step.at > time.now}in {fmtLeft(step.at - time.now)}{/if}{/snippet}
	</Steps>
</Card>
