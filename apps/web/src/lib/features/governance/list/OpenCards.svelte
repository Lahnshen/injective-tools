<script lang="ts">
	// The open proposals as cards above the list, when there are few (six at most): each its title, what it does in plain
	// words, its votes as a bar against the INJ that can vote with the quorum marked, the time left, and with a wallet,
	// how you voted. A card links to the proposal.
	// Props: proposals (the open ones), params (for the bar's scale and quorum; without them the bar shows shares of the
	// votes), now (ms), headlines (plain-words headlines by id, as they come).
	import Meter from '$lib/components/Meter.svelte'
	import { fmtPct } from '$lib/format'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { fetchVoteOf } from '../api'
	import VoteWord from '../components/VoteWord.svelte'
	import { VOTE } from '../status'
	import type { GovParams, ProposalSummary, Vote } from '../types'
	import { sharesOfBonded } from './figures'
	import { shares, timeLeft } from './view'

	interface Props {
		proposals: ProposalSummary[]
		params: GovParams | undefined
		now: number
		headlines: Record<number, string>
	}
	let { proposals, params, now, headlines }: Props = $props()

	const bonded = $derived(params ? BigInt(params.bondedTokens || '0') : 0n)

	// How the connected account voted on each proposal being voted on; null: it hasn't.
	let votes = $state<Record<number, Vote | null>>({})
	const voter = $derived(wallet.injectiveAddress)
	const votingIds = $derived(proposals.filter((p) => p.status === 'voting').map((p) => p.id).join(','))
	$effect(() => {
		const address = voter
		const ids = votingIds ? votingIds.split(',').map(Number) : []
		votes = {}
		if (!address || !ids.length) return
		const ctrl = new AbortController()
		for (const id of ids) {
			fetchVoteOf(id, address, { signal: ctrl.signal }).then(
				(v) => !ctrl.signal.aborted && (votes = { ...votes, [id]: v ?? null }),
				() => {},
			)
		}
		return () => ctrl.abort()
	})

	function bar(p: ProposalSummary) {
		if (bonded > 0n) return sharesOfBonded(p.tally, bonded).map((s) => ({ share: s.share, class: VOTE[s.option].bar, title: `${VOTE[s.option].label} ${fmtPct(s.share)} of staked INJ` }))
		return (shares(p.tally) ?? []).map((s) => ({ share: s.pct / 100, class: VOTE[s.option].bar, title: `${VOTE[s.option].label} ${s.pct.toFixed(2)}%` }))
	}
	const turnout = (p: ProposalSummary) => sharesOfBonded(p.tally, bonded).reduce((sum, s) => sum + s.share, 0)
</script>

<!-- As many abreast as fit, and together as wide as the page: two take half each. -->
<div class="@container">
	<div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-3">
		{#each proposals as p (p.id)}
			{@const vote = votes[p.id]}
			<a href="/governance/{p.id}" class="surface hover:bg-foreground/[0.02] flex min-w-0 flex-col transition-colors duration-100">
				<div class="flex flex-1 flex-col gap-2 px-3 py-2.5">
					<div class="min-w-0">
						<p class="text-muted-foreground text-xs leading-4 tabular-nums">#{p.id}</p>
						<p class="line-clamp-2 leading-5 font-medium [overflow-wrap:anywhere]" title={p.title}>{p.title || `Proposal #${p.id}`}</p>
					</div>
					<p class="text-muted-foreground line-clamp-3 min-h-8 text-xs leading-4 [overflow-wrap:anywhere]">
						{#if headlines[p.id]}{headlines[p.id]}{:else}<span class="skeleton inline-block h-3 w-4/5 rounded align-middle"></span>{/if}
					</p>
					<div class="mt-auto flex flex-col gap-1.5">
						{#if p.status === 'voting'}
							<Meter
								size="md"
								value={bar(p)}
								mark={bonded > 0n ? params?.quorum : undefined}
								label={bonded > 0n ? `Turnout ${fmtPct(turnout(p))}, quorum ${fmtPct(params?.quorum)}` : 'Votes by option'}
							/>
						{/if}
						<div class="text-muted-foreground flex items-center justify-between gap-3 text-xs leading-4 tabular-nums">
							<span>{timeLeft(p, now)}</span>
							{#if p.status === 'voting' && bonded > 0n}<span>Turnout {fmtPct(turnout(p), 1)}</span>{/if}
						</div>
					</div>
				</div>
				{#if voter && p.status === 'voting' && vote !== undefined}
					<p class="border-t px-3 py-2 text-xs leading-4">
						{#if vote}You voted <VoteWord {vote} />{:else}<span class="text-muted-foreground">You haven’t voted</span>{/if}
					</p>
				{/if}
			</a>
		{/each}
	</div>
</div>
