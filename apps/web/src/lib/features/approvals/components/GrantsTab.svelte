<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { authorizationTerms } from '$lib/features/explorer/describe/cosmos-authz'
	import Parts from '$lib/features/explorer/parts/Parts.svelte'
	import ShieldCheckIcon from '$lib/icons/shield-check-line.svelte'
	import type { TxResult } from '$lib/injective/tx'
	import { ms } from '$lib/motion'
	import { msgTypeOf, type GrantGroup } from '../grants'
	import { grantRisk } from '../risk'
	import Expiry from './Expiry.svelte'
	import Who from './Who.svelte'

	// The authz grants this account gave, one row per grantee: who, what each grant lets them do (two lines, "and 3 more"
	// opens the rest), when they end, Revoke. A phone shows all of it under who. This app's own trading grants ask first
	// (onask).
	// Props: groups (sorted), loading, error, onretry, own (Revoke shown), onrevoke(group), onrevoked(group), onask(group).
	interface Props {
		groups: GrantGroup[]
		loading: boolean
		error: string
		onretry: () => void
		own: boolean
		onrevoke: (g: GrantGroup) => Promise<TxResult>
		onrevoked: (g: GrantGroup) => void
		onask: (g: GrantGroup) => void
	}
	let { groups, loading, error, onretry, own, onrevoke, onrevoked, onask }: Props = $props()

	const SHOWN = 2
	const now = Date.now()
	let open = $state<Record<string, boolean>>({})
	const th = 'px-3 font-normal'
	type Term = ReturnType<typeof authorizationTerms>['what']
</script>

{#snippet may(g: GrantGroup, terms: Term[], expanded: boolean)}
	{#each expanded ? terms : terms.slice(0, SHOWN) as what, i (i)}
		<p class="first-letter:uppercase"><Parts parts={what} /></p>
	{/each}
	{#if !expanded}
		<button type="button" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs outline-none focus-visible:ring-2" onclick={() => (open[g.grantee] = true)}>
			and {terms.length - SHOWN} more
		</button>
	{/if}
{/snippet}

{#if loading}
	<div aria-busy="true" aria-label="Loading">
		<div class="bg-band h-8 border-b"></div>
		{#each { length: 2 }, i (i)}
			<div class="flex h-11 items-center gap-3 border-b px-3 last:border-b-0">
				<span class="flex w-1/4 flex-col gap-1.5"><span class="skeleton h-3 w-28 rounded-sm"></span><span class="skeleton h-2.5 w-20 rounded-sm"></span></span>
				<span class="skeleton h-3 w-1/3 rounded-sm"></span>
			</div>
		{/each}
	</div>
{:else if error && !groups.length}
	<LoadError what="the grants" {error} {onretry} />
{:else if !groups.length}
	<EmptyState icon={ShieldCheckIcon} title="No grants" />
{:else}
	<table class="w-full table-fixed text-left">
		<thead>
			<tr class="text-muted-foreground h-8 border-b text-xs">
				<th class={[th, 'sm:w-[40%]']}>Who</th>
				<th class={[th, 'hidden sm:table-cell']}>May</th>
				<th class={[th, 'hidden w-24 text-right sm:table-cell']}>Expires</th>
				{#if own}<th class="w-[5.5rem] pr-3"><span class="sr-only">Revoke</span></th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each groups as g (g.grantee)}
				{@const risk = grantRisk(g, now)}
				{@const terms = g.grants.map((grant) => authorizationTerms(grant.authorization, g.grantee).what)}
				{@const expanded = open[g.grantee] || terms.length <= SHOWN + 1}
				{@const revocable = g.grants.some((grant) => msgTypeOf(grant.authorization))}
				<tr class={['group border-b align-top last:border-b-0', g.expired && 'text-muted-foreground']} animate:flip={{ duration: ms(200) }} out:fade={{ duration: ms(150) }}>
					<td class="py-1.5 pr-2 pl-3 leading-4">
						<Who address={g.grantee} own={g.own} {risk} />
						<div class="mt-1.5 mb-0.5 sm:hidden">
							{@render may(g, terms, expanded)}
							<p class="text-muted-foreground mt-1 text-xs tabular-nums">{g.expired ? '' : 'Ends '}<Expiry at={g.expiresAt} {now} /></p>
						</div>
					</td>
					<td class="hidden px-3 py-1.5 leading-4 sm:table-cell">{@render may(g, terms, expanded)}</td>
					<td class="hidden px-3 py-1.5 text-right leading-4 tabular-nums sm:table-cell"><Expiry at={g.expiresAt} {now} /></td>
					{#if own}
						<td class="py-0.5 pr-3 text-right">
							{#if g.own}
								<Button variant="row" size="xs" class="-mr-2" onclick={() => onask(g)}>Revoke</Button>
							{:else}
								<TxButton label="Revoke" variant="row" size="xs" class="-mr-2" disabled={!revocable} disabledReason="Unknown kind" run={() => onrevoke(g)} onSuccess={() => onrevoked(g)} />
							{/if}
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
