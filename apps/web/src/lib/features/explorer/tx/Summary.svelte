<script lang="ts" module>
	/** A time in UTC, for a title: '2026-12-25 11:33:12 UTC'. */
	export const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`
</script>

<script lang="ts">
	import type { Snippet } from 'svelte'
	import Badge from '$lib/components/Badge.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import { fmtAge, fmtDayTime } from '$lib/dates'
	import CodeBlock from '../CodeBlock.svelte'
	import CopyText from '../CopyText.svelte'
	import type { Icon } from '../tx-icon'
	import AddressPart from '../parts/AddressPart.svelte'

	// A transaction at a glance: a 2px line along the top in the colour of how it ended; on the left its status, age and
	// time, what it does in words (what it tried to do, and why that failed, for a failed one), who signed it and its hash;
	// on the right four figures in cells (`cells`, Cell components). The sentence's lines come as a snippet.
	// Props: status, time? (ms; unset while pending), now, icon, sentence (snippet; unset while it is being worded: a
	// shimmer), reason? (why it failed, in words), log? (the raw error, behind "Details"), signers, hash, cells.
	interface Props {
		status: 'success' | 'failed' | 'pending'
		time?: number
		now: number
		icon: Icon
		sentence?: Snippet
		reason?: string
		log?: string
		signers: string[]
		hash: string
		cells: Snippet
	}
	let { status, time, now, icon, sentence, reason, log, signers, hash, cells }: Props = $props()

	let details = $state(false)
	const LINE = { success: 'bg-success', failed: 'bg-destructive', pending: 'bg-warning' }
</script>

<section class="surface relative min-w-0 overflow-clip">
	<div class={['absolute inset-x-0 top-0 h-0.5', LINE[status]]} aria-hidden="true"></div>
	<div class="grid lg:grid-cols-[minmax(0,1fr)_24rem]">
		<!-- The cells beside it may be taller: what's over goes between its three parts, evenly. -->
		<div class="flex min-w-0 flex-col justify-between gap-3 px-3 pt-3 pb-2.5">
			<div class="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-4">
				{#if status === 'success'}<Badge tone="success">Success</Badge>{:else if status === 'failed'}<Badge tone="destructive">Failed</Badge>{:else}<Badge tone="warning">Pending</Badge>{/if}
				{#if time !== undefined}
					<span class="tabular-nums">{fmtAge(time, now)} ago</span>
					<span class="tabular-nums" title={utc(time)}>{fmtDayTime(time, now)}</span>
				{/if}
			</div>
			<div class="flex min-w-0 items-start gap-3">
				<IconTile {icon} size="lg" class="shrink-0" />
				<!-- One line stands in the middle of the icon; more start at its top. -->
				<div class="flex min-h-9 min-w-0 flex-1 flex-col justify-center text-[17px] leading-[26px]">
					{#if status === 'failed'}<p class="text-muted-foreground text-xs leading-4">Tried to</p>{/if}
					{#if sentence}{@render sentence()}{:else}
						<div class="flex h-[26px] items-center"><span class="skeleton block h-4 w-80 max-w-full rounded"></span></div>
					{/if}
				</div>
			</div>
			{#if status === 'failed' && (reason || log)}
				<div class="tile flex flex-col gap-2 rounded-md px-3 py-2">
					<div class="flex items-start justify-between gap-3">
						<p class="text-destructive min-w-0 [overflow-wrap:anywhere]">{reason ?? 'It failed.'}</p>
						{#if log && log !== reason}
							<button type="button" class="text-muted-foreground hover:text-foreground shrink-0 text-xs leading-5" aria-expanded={details} onclick={() => (details = !details)}>
								{details ? 'Hide' : 'Details'}
							</button>
						{/if}
					</div>
					{#if details && log}<CodeBlock text={log} label="error" class="max-h-40" />{/if}
				</div>
			{/if}
			<dl class="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs leading-4">
				{#if signers.length}
					<dt class="text-muted-foreground">By</dt>
					<dd class="flex min-w-0 flex-wrap gap-x-3">
						{#each signers as signer (signer)}<span class="min-w-0 text-[13px]"><AddressPart address={signer} /></span>{/each}
					</dd>
				{/if}
				<dt class="text-muted-foreground">Hash</dt>
				<dd class="min-w-0"><CopyText text={hash} label="hash" class="leading-4" /></dd>
			</dl>
		</div>
		<div class="bg-border grid grid-cols-2 gap-px border-t lg:border-t-0 lg:border-l">
			{@render cells()}
		</div>
	</div>
</section>
