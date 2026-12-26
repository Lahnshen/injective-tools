<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { kindIcon } from '../kind-icon'
	import { VOTE, isActive } from '../status'
	import type { ProposalSummary } from '../types'
	import { endedOn, kindLine, shares, sharesText, timeLeft } from './view'

	// One proposal as a two-line row linking to its page: the kind's icon, the title, then "#725 Upgrades the chain’s
	// software" (an open one: what it does, in plain words). On the
	// right, for an open one, the result so far (nothing while nobody voted) over the time left; for an ended one how it
	// ended and the day. On a phone the right side goes under the title, on one line.
	// Props: proposal, now (ms, for the time left), headline? (an open one's, in plain words, in place of its kind).
	let { proposal: p, now, headline }: { proposal: ProposalSummary; now: number; headline?: string } = $props()

	const open = $derived(isActive(p.status))
	const list = $derived(open ? shares(p.tally) : undefined)
	const ENDED = {
		passed: { label: 'Passed', tone: 'success' },
		rejected: { label: 'Rejected', tone: 'neutral' },
		failed: { label: 'Failed', tone: 'destructive' },
	} as const
	const ended = $derived(p.status === 'passed' || p.status === 'rejected' || p.status === 'failed' ? ENDED[p.status] : undefined)
</script>

<a href="/governance/{p.id}" class="hover:bg-foreground/[0.04] flex items-center gap-3 border-b px-3 py-2 last:border-b-0 max-sm:items-start">
	<IconTile icon={kindIcon(p.types)} />
	<div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-6">
		<div class="min-w-0 flex-1 leading-4">
			<p class="truncate font-medium" title={p.title}>{p.title || `Proposal #${p.id}`}</p>
			<p class="text-muted-foreground truncate text-xs tabular-nums" title={headline}><span class="mr-2">#{p.id}</span>{kindLine(p, headline)}</p>
		</div>
		<div class="text-muted-foreground flex shrink-0 items-center gap-2 text-xs leading-4 whitespace-nowrap tabular-nums sm:flex-col sm:items-end sm:gap-1">
			{#if open}
				{#if list}
					<div class="flex h-3 items-center">
						<Meter
							size="sm"
							class="w-28"
							label={sharesText(list)}
							value={list.map((s) => ({ share: s.pct / 100, class: VOTE[s.option].bar, title: `${VOTE[s.option].label} ${s.pct.toFixed(2)}%` }))}
						/>
					</div>
				{/if}
				<span>{#if p.expedited}Expedited · {/if}{timeLeft(p, now)}</span>
			{:else}
				<span class="flex items-center gap-2">
					{#if ended}<Badge tone={ended.tone}>{ended.label}</Badge>{/if}
					<span class="w-14 text-right max-sm:w-auto max-sm:text-left">{endedOn(p)}</span>
				</span>
			{/if}
		</div>
	</div>
</a>
