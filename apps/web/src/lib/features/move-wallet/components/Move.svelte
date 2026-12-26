<script lang="ts">
	import { fly } from 'svelte/transition'
	import Notice from '$lib/components/Notice.svelte'
	import Steps, { type StepState } from '$lib/components/Steps.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import CopyText from '$lib/features/explorer/CopyText.svelte'
	import { fmtUsd, short } from '$lib/format'
	import { accountUrl, txUrl } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import type { Recipient } from '$lib/features/portfolio/address'
	import { contentsOf, type JobState, type Mover } from '../mover.svelte'

	// Step 3: the plan, a transaction a line with its state, and the one button: check, move, go on.
	// Above it who gets it, in full: the last look before everything goes.
	// Props: mover, recipient, worth (USD of the chosen tokens), onmove (sends what's checked), ongoon (reads the wallet again, then checks and sends what's
	// left), oncheck (checks again after a failed check).
	let { mover, recipient, worth, onmove, ongoon, oncheck }: { mover: Mover; recipient: Recipient; worth: number; onmove: () => void; ongoon: () => void; oncheck: () => void } = $props()

	const STATE: Record<JobState, StepState> = { waiting: 'todo', confirm: 'active', sent: 'active', done: 'done', failed: 'error', unconfirmed: 'waiting', skipped: 'skipped' }
	const WORDS: Record<JobState, string> = { waiting: 'Waiting', confirm: 'Confirm in your wallet', sent: 'Sent', done: 'Done', failed: 'Failed', unconfirmed: 'Not confirmed yet', skipped: 'Skipped' }

	const steps = $derived(mover.jobs.map((j) => ({ label: j.label, state: STATE[j.state], sub: j.error ?? contentsOf(j.tx), job: j })))
	const stopped = $derived(mover.phase === 'stopped')
	const waiting = $derived(mover.jobs.filter((j) => j.state === 'waiting').length)
	const evmUnconfirmed = $derived(mover.jobs.some((j) => j.state === 'unconfirmed' && j.evm))
</script>

{#if mover.phase === 'checking' && !mover.jobs.length}
	<div class="flex flex-col gap-3 p-3">
		{#each { length: 2 }, i (i)}<div class="flex items-center gap-3"><span class="skeleton block size-5 rounded-full"></span><span class="skeleton block h-4 flex-1 rounded-md"></span></div>{/each}
		<p class="text-muted-foreground flex items-center gap-2 text-xs"><Spinner class="size-3" />Checking every transaction before the first is signed…</p>
	</div>
{:else}
	<div class="flex items-start justify-between gap-4 border-b px-3 py-2.5">
		<div class="min-w-0">
			<p class="text-muted-foreground text-xs">To</p>
			<CopyText text={recipient.inj} href={accountUrl(recipient.inj)} />
		</div>
		{#if worth && mover.phase !== 'finished' && mover.phase !== 'stopped'}
			<div class="shrink-0 text-right">
				<p class="text-muted-foreground text-xs">Worth</p>
				<p class="leading-5 tabular-nums">{fmtUsd(worth)}</p>
			</div>
		{/if}
	</div>
	{#if mover.jobs.length}
		<Steps steps={steps} label="Transactions" numbered class="pt-3 pb-1">
			{#snippet end(step)}
				{@const j = step.job}
				{#if j.hash && (j.state === 'done' || j.state === 'sent' || j.state === 'unconfirmed')}
					<a href={txUrl(j.hash)} class="hover:text-foreground underline-offset-2 hover:underline">{WORDS[j.state]}</a>
				{:else}
					{WORDS[j.state]}
				{/if}
			{/snippet}
		</Steps>
	{/if}

	<div class="flex flex-col gap-3 p-3">
		{#if mover.leftOut.length}
			<Notice tone="warning">
				Left out, the chain refuses them: {mover.leftOut.map((l) => `${l.label} (${l.why.replace(/\.$/, '')})`).join(', ')}.
			</Notice>
		{/if}
		{#if mover.error}
			<Notice tone="destructive">{mover.error}</Notice>
		{/if}
		{#if evmUnconfirmed && stopped}
			<Notice tone="warning">An EVM transaction isn’t confirmed yet. Check it before going on: what it sends is read again from the wallet.</Notice>
		{/if}

		{#if mover.phase === 'finished'}
			<div in:fly={{ y: 6, duration: ms(200) }} class="-mx-3 flex flex-col gap-1 border-t px-3 pt-2.5">
				<p class="font-medium">Moved to {short(recipient.inj, 10, 6)}</p>
				<p class="text-muted-foreground text-xs">What stays here is listed in the step before. Approvals and grants of this wallet stay too.</p>
				<div class="mt-2 flex gap-2">
					<Button href="/?address={recipient.inj}" variant="outline" size="sm">Its portfolio</Button>
					<Button href={accountUrl(recipient.inj)} variant="outline" size="sm">Open in explorer</Button>
				</div>
			</div>
		{:else if mover.phase === 'idle'}
			<Button size="lg" class="w-full" onclick={oncheck}>Check again</Button>
		{:else if mover.phase === 'checking'}
			<Button size="lg" class="w-full" disabled><Spinner class="size-4" />Checking…</Button>
		{:else if mover.phase === 'sending'}
			<Button size="lg" class="w-full" disabled><Spinner class="size-4" />Confirm in your wallet</Button>
		{:else if stopped}
			<Button size="lg" class="w-full" onclick={ongoon}>Go on</Button>
		{:else if !waiting}
			<Button size="lg" class="w-full" disabled>Nothing to move</Button>
		{:else}
			<Button size="lg" class="w-full" onclick={onmove}>{waiting === 1 ? 'Move' : `Move in ${waiting} signatures`}</Button>
		{/if}
	</div>
{/if}
