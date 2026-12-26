<script lang="ts">
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fmtPct, fmtRaw, short, toHuman } from '$lib/format'
	import { INJ_DECIMALS, accountUrl } from '$lib/injective/config'
	import { injNumber } from '$lib/features/stake/math'
	import { loadMarket, stake } from '$lib/features/stake/state.svelte'
	import type { Validator } from '$lib/features/stake/types'
	import { validatorAccount } from '../account'
	import { fetchDeposits, fetchVotes } from '../api'
	import type { Deposit, Proposal, Vote } from '../types'
	import VoteWord from './VoteWord.svelte'

	// Who voted and who deposited on an active proposal (the chain deletes both when it ends), as tabs over one table:
	// validators by voting power, everyone else (whose voting power isn't known), deposits by size. Refreshed every minute.
	// Props: proposal (deposit or voting period only).
	let { proposal }: { proposal: Proposal } = $props()

	const STEP = 20
	const REFRESH_MS = 60_000

	const id = $derived(proposal.id)
	const voting = $derived(proposal.status === 'voting')
	// Reload when the page reloads a changed proposal (after a vote or deposit), not on every new object.
	const version = $derived(`${proposal.totalDeposit}:${Object.values(proposal.tally).join(',')}`)

	let votes = $state<Vote[]>()
	let deposits = $state<Deposit[]>()
	let error = $state('')
	let attempt = $state(0)
	type Tab = 'validators' | 'others' | 'deposits'
	let tab = $state<Tab>('validators')
	let limit = $state(STEP)

	$effect(() => {
		void loadMarket()
	})

	$effect(() => {
		void version
		void attempt
		const [proposalId, withVotes] = [id, voting]
		const ctrl = new AbortController()
		const load = async () => {
			try {
				const [v, d] = await Promise.all([withVotes ? fetchVotes(proposalId, { signal: ctrl.signal }) : [], fetchDeposits(proposalId, { signal: ctrl.signal })])
				if (ctrl.signal.aborted) return
				// One row per address, even if the pages of a list changed while they were read.
				votes = [...new Map(v.map((x) => [x.voter, x])).values()]
				deposits = [...new Map(d.map((x) => [x.depositor, x])).values()]
				error = ''
			} catch (err) {
				if (!ctrl.signal.aborted) error = err instanceof Error ? err.message : String(err)
			}
		}
		void load()
		const timer = setInterval(() => !document.hidden && void load(), REFRESH_MS)
		return () => {
			ctrl.abort()
			clearInterval(timer)
		}
	})

	/** Validators of the active set by the account address they vote from. */
	const byAccount = $derived(
		new Map(
			stake.validators.flatMap((v): [string, Validator][] => {
				const account = validatorAccount(v.operatorAddress)
				return account ? [[account, v]] : []
			}),
		),
	)

	const byPower = (a: bigint, b: bigint) => (b > a ? 1 : b < a ? -1 : 0)
	const all = $derived((votes ?? []).map((vote) => ({ vote, validator: byAccount.get(vote.voter) })))
	const validatorRows = $derived(all.filter((r) => r.validator).sort((a, b) => byPower(BigInt(a.validator!.votingPower), BigInt(b.validator!.votingPower))))
	const otherRows = $derived(all.filter((r) => !r.validator))
	const depositRows = $derived([...(deposits ?? [])].sort((a, b) => byPower(BigInt(a.amount), BigInt(b.amount))))

	// Only the lists with someone in them.
	const tabs = $derived(
		(
			[
				{ value: 'validators', label: 'Validators', count: validatorRows.length },
				{ value: 'others', label: validatorRows.length ? 'Other voters' : 'Voters', count: otherRows.length },
				{ value: 'deposits', label: 'Deposits', count: depositRows.length },
			] satisfies { value: Tab; label: string; count: number }[]
		).filter((t) => t.count),
	)
	const view = $derived<Tab>(tabs.some((t) => t.value === tab) ? tab : (tabs[0]?.value ?? 'validators'))
	const rows = $derived(view === 'validators' ? validatorRows : otherRows)
	const loading = $derived(votes === undefined || deposits === undefined)
	const shownCount = $derived(view === 'deposits' ? depositRows.length : rows.length)

	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })

	function show(next: string) {
		tab = next as Tab
		limit = STEP
	}
</script>

{#snippet account(address: string)}
	<a href={accountUrl(address)} class="focus-visible:ring-ring rounded-sm font-mono text-xs underline-offset-2 outline-none hover:underline focus-visible:ring-2" title={address}>{short(address, 10, 6)}</a>
{/snippet}

<Section>
	{#snippet header()}
		{#if tabs.length > 1}
			<SegmentedTabs size="text" label="Participants" value={view} options={tabs.map((t) => ({ ...t, count: t.count.toLocaleString('en-US') }))} onchange={show} />
		{:else}
			<h2 class="leading-5 font-medium">{voting ? 'Votes' : 'Deposits'}</h2>
		{/if}
	{/snippet}

	{#if loading && error}
		<LoadError what={voting ? 'the votes' : 'the deposits'} {error} onretry={() => attempt++} />
	{:else if loading}
		<div aria-busy="true" aria-label="Loading">
			{#each { length: 5 }, i (i)}
				<div class="flex h-9 items-center justify-between gap-6 border-b px-3 last:border-b-0">
					<span class="skeleton h-3.5 w-40 rounded"></span>
					<span class="skeleton h-3.5 w-20 rounded"></span>
				</div>
			{/each}
		</div>
	{:else if !shownCount}
		<EmptyState title={voting ? 'No votes yet' : 'No deposits yet'} />
	{:else}
		<table class="w-full table-fixed text-left">
			<thead class="text-muted-foreground text-xs">
				<tr class="h-8 border-b">
					{#if view === 'deposits'}
						<th class="px-3 font-normal">Depositor</th>
						<th class="w-40 px-3 text-right font-normal">Amount</th>
					{:else}
						<th class="px-3 font-normal">{view === 'validators' ? 'Validator' : 'Voter'}</th>
						<th class={['font-normal', view === 'validators' ? 'w-28 px-3 sm:w-36' : 'w-40 px-3 text-right']}>Vote</th>
						{#if view === 'validators'}<th class="w-28 px-3 text-right font-normal whitespace-nowrap sm:w-44">Voting power</th>{/if}
					{/if}
				</tr>
			</thead>
			<tbody>
				{#if view === 'deposits'}
					{#each depositRows.slice(0, limit) as d (d.depositor)}
						<tr class="h-9 border-b last:border-b-0">
							<td class="px-3">{@render account(d.depositor)}</td>
							<td class="px-3 text-right tabular-nums" title={`${toHuman(d.amount, INJ_DECIMALS)} INJ`}>{fmtRaw(d.amount, INJ_DECIMALS)} INJ</td>
						</tr>
					{/each}
				{:else}
					{#each rows.slice(0, limit) as { vote, validator } (vote.voter)}
						<tr class="h-9 border-b last:border-b-0">
							{#if validator}
								<td class="truncate px-3"><span class="font-medium" title={vote.voter}>{validator.moniker}</span></td>
								<td class="truncate px-3 text-xs"><VoteWord {vote} /></td>
								<td class="px-3 text-right whitespace-nowrap tabular-nums" title={`${toHuman(validator.votingPower, INJ_DECIMALS)} INJ`}>
									<span class="text-muted-foreground mr-1.5 hidden text-xs sm:inline">{compact.format(injNumber(BigInt(validator.votingPower)))} INJ</span>{fmtPct(validator.votingPowerShare)}
								</td>
							{:else}
								<td class="px-3">{@render account(vote.voter)}</td>
								<td class="truncate px-3 text-right text-xs"><VoteWord {vote} /></td>
							{/if}
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
		{#if shownCount > limit}<More onclick={() => (limit += STEP)} />{/if}
	{/if}
</Section>
