<script lang="ts">
	import Steps, { type Step, type StepState } from '$lib/components/Steps.svelte'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import type { Net } from '$lib/injective/config'
	import { payments, peopleIn } from '../plan'
	import type { Batch, BatchState } from '../types'

	// How each transaction of a send went, a step each: waiting, being confirmed in the wallet or sent out, not confirmed yet
	// (looked up until it's known), sent, or failed (with the reason, and a way to send a long one as two). With its explorer
	// link once it has a hash. A long send's list scrolls.
	// Props: batches, states (by batch), net (whose explorer), running (the send is going on right now), onsplit(i).
	interface Props {
		batches: Batch[]
		states: BatchState[]
		net: Net
		running: boolean
		onsplit: (i: number) => void
	}
	let { batches, states, net, running, onsplit }: Props = $props()

	const STATE: Record<BatchState['status'], StepState> = { pending: 'todo', sending: 'active', unconfirmed: 'waiting', done: 'done', failed: 'error' }
	const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

	const steps = $derived<(Step & { batch: Batch; tx: BatchState })[]>(
		batches.map((batch, i) => {
			const tx = states[i] ?? { status: 'pending' }
			return { label: `Transaction${batches.length > 1 ? ` ${i + 1}` : ''}`, state: STATE[tx.status], sub: plural(peopleIn(batch.recipients), 'recipient'), batch, tx }
		}),
	)
</script>

<Steps {steps} label="Transactions" class={['py-2', batches.length > 8 && 'max-h-80 overflow-y-auto'].filter(Boolean).join(' ')}>
	{#snippet end({ tx }, i)}
		{#if tx.status === 'pending'}Waiting
		{:else if tx.status === 'sending'}{tx.txHash ? 'Sending…' : 'Confirm in wallet…'}
		{:else if tx.status === 'unconfirmed'}Not confirmed yet
		{:else if tx.status === 'done'}<span class="text-success">Sent</span>
		{:else}Failed{/if}
		{#if tx.txHash}
			<a href={net.txUrl(tx.txHash)} target="_blank" rel="noreferrer" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center rounded-sm outline-none focus-visible:ring-2" aria-label="View transaction {i + 1}" title="View on explorer">
				<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
			</a>
		{/if}
	{/snippet}
	{#snippet below({ batch, tx }, i)}
		{#if tx.status === 'failed' && tx.error}
			<p class="text-destructive mt-0.5 text-xs leading-4 break-words">
				{tx.error}
				{#if tx.long && !running && payments(batch.recipients).length > 1}
					<button type="button" class="text-foreground ml-1 font-medium underline underline-offset-2 hover:no-underline" onclick={() => onsplit(i)}>Send it as two transactions</button>
				{/if}
			</p>
		{:else if tx.status === 'unconfirmed'}
			<p class="text-muted-foreground mt-0.5 text-xs leading-4">It may still go through. The rest waits until that’s known, up to 5 minutes.</p>
		{/if}
	{/snippet}
</Steps>
