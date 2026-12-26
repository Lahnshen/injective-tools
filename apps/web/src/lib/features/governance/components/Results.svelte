<script lang="ts">
	// A proposal's votes: one stacked bar, then each option's share and INJ. While voting, how it stands against the rules
	// that decide it, each a line and a bar marked at its target (turnout against quorum, approval against the threshold,
	// veto against its limit); once ended, why it failed beside the title (the page's top says that it passed or not) and,
	// with a wallet, how you voted. Not shown before voting starts.
	// Props: proposal, params (the governance rules; the voting rows need them).
	import Badge from '$lib/components/Badge.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Section from '$lib/components/Section.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtPct, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import { VOTE, VOTE_OPTIONS } from '../status'
	import type { GovParams, Proposal } from '../types'
	import { standing } from '../tally'
	import PastVote from './PastVote.svelte'

	let { proposal, params }: { proposal: Proposal; params: GovParams | undefined } = $props()

	const voting = $derived(proposal.status === 'voting')
	const s = $derived(standing(proposal.tally, proposal.expedited, params))

	const outcome = $derived(proposal.status === 'failed' ? 'Passed, failed to run' : proposal.status === 'rejected' && s.vetoed ? 'Vetoed' : undefined)

	/** '19.16M INJ'. */
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
	const inj = (raw: bigint) => `${compact.format(Number(toHuman(raw, INJ_DECIMALS)))} INJ`
	/** A threshold: '33.4%', '50%'. */
	const pct = (x: number) => `${Number((x * 100).toFixed(2))}%`
	/** What missing a rule means. The chain doesn't reject an expedited proposal: it clears the votes and starts over. */
	const miss = (burns: boolean) =>
		proposal.expedited ? 'it goes on as a regular proposal and everyone votes again' : `the proposal fails${burns ? ' and its deposit is burned' : ''}`
</script>

{#snippet rule(label: string, tip: string, value: number, target: number, targetText: string, tone: string, state: string)}
	<div class="flex flex-col gap-1.5">
		<div class="flex h-4 items-center gap-1.5 text-xs tabular-nums">
			<span class="text-muted-foreground">{label}</span>
			<InfoTip text={tip} label="About {label.toLowerCase()}" />
			<span class="ml-auto">{fmtPct(value)}</span>
			<span class="text-muted-foreground">{targetText}</span>
		</div>
		<Meter size="sm" {value} mark={target} {tone} label="{label} {fmtPct(value)}, {targetText}: {state}" />
	</div>
{/snippet}

<Section title={voting ? 'Results so far' : 'Results'}>
	{#snippet actions()}
		{#if outcome}<Badge tone="destructive">{outcome}</Badge>{/if}
	{/snippet}
	<div class="px-3 pt-3 pb-1">
		<Meter
			size="lg"
			label="Votes by option"
			class="mb-1"
			value={VOTE_OPTIONS.map((option) => ({ share: s.votes[option] > 0n ? s.share[option] : 0, class: VOTE[option].bar, title: `${VOTE[option].label} ${fmtPct(s.share[option])}` }))}
		/>
		{#each VOTE_OPTIONS as option (option)}
			<div class="flex h-7 items-center gap-2 tabular-nums">
				<span class={['size-2 shrink-0 rounded-[2px]', VOTE[option].bar]} aria-hidden="true"></span>
				<span>{VOTE[option].label}</span>
				<span class="ml-auto font-medium">{fmtPct(s.share[option])}</span>
				<span class="text-muted-foreground w-20 text-right text-xs" title="{toHuman(s.votes[option], INJ_DECIMALS)} INJ">{inj(s.votes[option])}</span>
			</div>
		{/each}
	</div>
	{#if voting && params && s.turnout !== undefined}
		<div class="flex flex-col gap-3 border-t px-3 pt-2.5 pb-3">
			{@render rule(
				'Turnout',
				`All votes, Abstain included, as a share of staked INJ. Under ${pct(params.quorum)} when voting ends, ${miss(params.burnVoteQuorum)}.`,
				s.turnout,
				params.quorum,
				`needs ${pct(params.quorum)}`,
				s.quorate ? 'bg-long' : 'bg-foreground/45',
				s.quorate ? 'met' : 'not met',
			)}
			{@render rule(
				'Approval',
				`Yes as a share of Yes, No and No with veto: Abstain doesn't count. It passes above ${pct(s.threshold)}${proposal.expedited ? `; otherwise ${miss(false)}` : ''}.`,
				s.yes,
				s.threshold,
				`needs over ${pct(s.threshold)}`,
				s.yesAbove ? 'bg-long' : 'bg-foreground/45',
				s.yesAbove ? 'met' : 'not met',
			)}
			{@render rule(
				'Veto',
				`No with veto as a share of all votes. Above ${pct(params.vetoThreshold)}, ${miss(params.burnVoteVeto)}.`,
				s.veto,
				params.vetoThreshold,
				`limit ${pct(params.vetoThreshold)}`,
				s.vetoed ? 'bg-short' : 'bg-foreground/45',
				s.vetoed ? 'passed' : 'under it',
			)}
		</div>
	{:else if !voting}
		<PastVote {proposal} />
	{/if}
</Section>
