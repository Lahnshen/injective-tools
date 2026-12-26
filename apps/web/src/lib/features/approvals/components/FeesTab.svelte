<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { duration } from '$lib/features/explorer/describe/cosmos-util'
	import { coins } from '$lib/features/explorer/describe/parts'
	import Parts from '$lib/features/explorer/parts/Parts.svelte'
	import ShieldCheckIcon from '$lib/icons/shield-check-line.svelte'
	import type { TxResult } from '$lib/injective/tx'
	import { ms } from '$lib/motion'
	import { allowanceFacts, type FeeAllowance } from '../grants'
	import Expiry from './Expiry.svelte'
	import Who from './Who.svelte'

	// Fee allowances in two groups: the ones this account pays for ("You pay for", with Revoke) and the ones others pay for
	// it ("They pay for you"). Each: who, what's left, per what period, when it ends.
	// Props: given, received, loading, error, onretry, own (Revoke shown), isOwn(grantee) (this app's trading: its Revoke
	// asks first, onask), onrevoke(fee), onrevoked(fee), onask(fee).
	interface Props {
		given: FeeAllowance[]
		received: FeeAllowance[]
		loading: boolean
		error: string
		onretry: () => void
		own: boolean
		isOwn: (grantee: string) => boolean
		onrevoke: (f: FeeAllowance) => Promise<TxResult>
		onrevoked: (f: FeeAllowance) => void
		onask: (f: FeeAllowance) => void
	}
	let { given, received, loading, error, onretry, own, isOwn, onrevoke, onrevoked, onask }: Props = $props()

	const now = Date.now()
	// The period column only when one of them renews each period.
	const periodic = $derived([...given, ...received].some((f) => allowanceFacts(f.allowance).period !== undefined))
	const th = 'px-3 font-normal'
	const heading = 'bg-band text-muted-foreground h-8 border-b px-3 text-left text-xs font-normal'
</script>

{#snippet rows(list: FeeAllowance[], mine: boolean)}
	{#each list as f (`${f.granter}:${f.grantee}`)}
		{@const facts = allowanceFacts(f.allowance)}
		{@const other = mine ? f.grantee : f.granter}
		{@const every = duration(facts.period)}
		{@const expired = facts.expiresAt !== undefined && facts.expiresAt <= now}
		<tr class={['group h-11 border-b last:border-b-0', expired && 'text-muted-foreground']} animate:flip={{ duration: ms(200) }} out:fade={{ duration: ms(150) }}>
			<td class="py-1.5 pr-2 pl-3 leading-4"><Who address={other} own={mine && isOwn(other)} /></td>
			<td class="px-3 py-1.5 text-right leading-4 tabular-nums">
				{#if facts.left}<Parts parts={coins(facts.left)} />{:else}<Badge tone="warning">No limit</Badge>{/if}
				{#if facts.only.length}<p class="text-muted-foreground text-xs">For {facts.only.length} kind{facts.only.length === 1 ? '' : 's'} of transaction</p>{/if}
			</td>
			{#if periodic}<td class="text-muted-foreground hidden px-3 text-right md:table-cell">{every ? `Every ${every}` : ''}</td>{/if}
			<td class="px-3 text-right tabular-nums"><Expiry at={facts.expiresAt} {now} /></td>
			{#if own}
				<td class="pr-3 text-right">
					{#if mine && isOwn(other)}
						<Button variant="row" size="xs" class="-mr-2" onclick={() => onask(f)}>Revoke</Button>
					{:else if mine}
						<TxButton label="Revoke" variant="row" size="xs" class="-mr-2" run={() => onrevoke(f)} onSuccess={() => onrevoked(f)} />
					{/if}
				</td>
			{/if}
		</tr>
	{/each}
{/snippet}

{#if loading}
	<div aria-busy="true" aria-label="Loading">
		<div class="bg-band h-8 border-b"></div>
		{#each { length: 2 }, i (i)}
			<div class="flex h-11 items-center justify-between gap-3 border-b px-3 last:border-b-0">
				<span class="skeleton h-3 w-32 rounded-sm"></span>
				<span class="skeleton h-3 w-20 rounded-sm"></span>
			</div>
		{/each}
	</div>
{:else if error && !given.length && !received.length}
	<LoadError what="the fee allowances" {error} {onretry} />
{:else if !given.length && !received.length}
	<EmptyState icon={ShieldCheckIcon} title="No fee allowances" />
{:else}
	<table class="w-full table-fixed text-left">
		<thead>
			<tr class="text-muted-foreground h-8 border-b text-xs">
				<th class={th}>Who</th>
				<th class={[th, 'w-[30%] text-right sm:w-[22%]']}>Left</th>
				{#if periodic}<th class={[th, 'hidden w-[16%] text-right md:table-cell']}>Period</th>{/if}
				<th class={[th, 'w-24 text-right']}>Expires</th>
				{#if own}<th class="w-[5.5rem] pr-3"><span class="sr-only">Revoke</span></th>{/if}
			</tr>
		</thead>
		{#if given.length}
			<tbody>
				<tr><th colspan="5" class={heading}>You pay for</th></tr>
				{@render rows(given, true)}
			</tbody>
		{/if}
		{#if received.length}
			<tbody class="border-t">
				<tr><th colspan="5" class={heading}>They pay for you</th></tr>
				{@render rows(received, false)}
			</tbody>
		{/if}
	</table>
{/if}
