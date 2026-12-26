<script lang="ts">
	import Modal from '$lib/components/Modal.svelte'
	import Steps, { type Step, type StepState } from '$lib/components/Steps.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtRaw } from '$lib/format'
	import { INJ_DECIMALS, txUrl } from '$lib/injective/config'
	import { STEPS, type CommitFlow, type StepKey, type StepStatus } from '../commit.svelte'

	// A commit's steps (CommitFlow runs them), each with its status. The failing step says why (a commit that was sent
	// and isn't confirmed shows as waiting, not failed), with Retry when trying again can help; when the commit is in, its
	// transaction. Closing the dialog stops the flow before its next step; a commit that was sent goes on, and a toast
	// reports it. Props: bind:open, flow (the commit shown).
	let { open = $bindable(false), flow }: { open: boolean; flow: CommitFlow | undefined } = $props()

	const amount = $derived(flow ? fmtRaw(flow.amount, INJ_DECIMALS) : '')
	const labels = $derived<Record<StepKey, string>>({
		region: 'Check region',
		sign: 'Sign a free message',
		ticket: 'Get a commit ticket',
		commit: `Commit ${amount} INJ`,
	})
	/** What the user has to do while a step waits on their wallet. */
	const HINTS: Partial<Record<StepKey, string>> = {
		sign: 'It signs you in to Injective’s BuyBack service: no transaction.',
		commit: 'Confirm the transaction in your wallet.',
	}

	const stateOf = (status: StepStatus): StepState =>
		status === 'running' ? 'active' : status === 'done' ? 'done' : status === 'failed' ? (flow?.unconfirmed ? 'waiting' : 'error') : 'todo'
	const steps = $derived<(Step & { key: StepKey })[]>(flow ? STEPS.map((key) => ({ key, label: labels[key], state: stateOf(flow.status[key]) })) : [])

	$effect(() => {
		if (!open) flow?.close()
	})
</script>

<Modal bind:open title="Commit {amount} INJ" description={flow ? `Community BuyBack, round ${flow.roundId}` : undefined} size="sm">
	{#if flow}
		<div class="flex flex-col gap-3">
			<Steps {steps} label="Commit steps" class="px-0">
				{#snippet below(step)}
					{#if flow.status[step.key] === 'failed'}
						<p class={['mt-1 text-xs leading-4', flow.unconfirmed ? 'text-warning' : 'text-destructive']} role="alert">{flow.error}</p>
					{:else if flow.status[step.key] === 'running' && HINTS[step.key]}
						<p class="text-muted-foreground mt-0.5 text-xs leading-4">{HINTS[step.key]}</p>
					{/if}
				{/snippet}
			</Steps>

			{#if flow.txHash || flow.unconfirmed}
				<div class="text-muted-foreground flex flex-col items-start gap-2 text-xs leading-4">
					{#if flow.txHash}<p>Your share is on this page. Its rewards can be claimed here once the round’s auction has ended.</p>{/if}
					<a class="hover:text-foreground underline-offset-2 hover:underline" href={txUrl(flow.txHash || flow.unconfirmed)} target="_blank">View transaction</a>
				</div>
			{/if}

			{#if flow.txHash}
				<Button size="lg" class="w-full text-[13px]" onclick={() => (open = false)}>Done</Button>
			{:else if flow.error && !flow.final}
				<Button size="lg" class="w-full text-[13px]" onclick={() => void flow.run()}>Retry</Button>
			{/if}
		</div>
	{/if}
</Modal>
