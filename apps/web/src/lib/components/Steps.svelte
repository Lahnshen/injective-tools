<script lang="ts" module>
	/** 'waiting' is under way but out of our hands (sent, not confirmed yet); 'skipped' won't happen. */
	export type StepState = 'todo' | 'active' | 'waiting' | 'done' | 'error' | 'skipped'

	export interface Step {
		label: string
		state: StepState
		/** A muted line under the label. */
		sub?: string
		/** That line's tooltip: an exact time. */
		title?: string
	}
</script>

<script lang="ts" generics="T extends Step">
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import SubtractIcon from '$lib/icons/subtract-line.svelte'
	import TimeIcon from '$lib/icons/time-line.svelte'
	import { cn } from '$lib/utils'
	import type { Snippet } from 'svelte'
	import { Spinner } from './ui/spinner'

	// Things that happen one after the other, a marker each and a line from one to the next: a transfer's progress, the
	// transactions of a send, a proposal's dates.
	// Props: steps, label? (accessible name; default "Progress"), numbered? (a step still to come shows its number), end?
	// (snippet(step, i): on the right, instead of the state in words), below? (snippet(step, i): under the step: why it
	// failed, a button), class? (its sides are px-3, like a table's cells).
	interface Props {
		steps: T[]
		label?: string
		numbered?: boolean
		end?: Snippet<[T, number]>
		below?: Snippet<[T, number]>
		class?: string
	}
	let { steps, label = 'Progress', numbered = false, end, below, class: className = '' }: Props = $props()

	const WORD: Record<StepState, string> = { todo: '', active: 'In progress', waiting: 'Not confirmed yet', done: '', error: 'Failed', skipped: 'Skipped' }
	const TONE: Partial<Record<StepState, string>> = { waiting: 'text-warning', error: 'text-destructive' }
	const MARK: Record<StepState, string> = {
		todo: 'text-muted-foreground inset-ring inset-ring-input',
		active: 'text-foreground bg-foreground/[0.08]',
		waiting: 'text-warning bg-warning/15',
		done: 'text-success bg-success/15',
		error: 'text-destructive bg-destructive/15',
		skipped: 'text-muted-foreground bg-foreground/[0.06]',
	}
	const over = (state: StepState) => state === 'done' || state === 'skipped'
</script>

<ol class={cn('flex flex-col px-3', className)} aria-label={label}>
	{#each steps as step, i (i)}
		<li class="group/step flex gap-3">
			<div class="flex flex-col items-center gap-1 pb-1 group-last/step:pb-0" aria-hidden="true">
				<span class={['flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums transition-colors [&>svg]:size-3', MARK[step.state]]}>
					{#if step.state === 'done'}<CheckIcon />
					{:else if step.state === 'active'}<Spinner class="size-3" />
					{:else if step.state === 'waiting'}<TimeIcon />
					{:else if step.state === 'error'}<CloseIcon />
					{:else if step.state === 'skipped'}<SubtractIcon />
					{:else if numbered}{i + 1}{/if}
				</span>
				<span class={['w-px flex-1 transition-colors group-last/step:hidden', over(step.state) ? 'bg-foreground/20' : 'bg-border']}></span>
			</div>
			<div class="min-w-0 flex-1 pb-3 group-last/step:pb-0">
				<div class="flex min-h-5 items-start justify-between gap-3 leading-5">
					<span class={['min-w-0 truncate', step.state === 'todo' ? 'text-muted-foreground' : 'font-medium', step.state === 'skipped' && 'text-muted-foreground line-through decoration-1']} title={step.label}>{step.label}</span>
					<span class={['flex shrink-0 items-center gap-1.5 text-xs leading-5 tabular-nums', TONE[step.state] ?? 'text-muted-foreground']}>
						{#if end}{@render end(step, i)}{:else}{WORD[step.state]}{/if}
						{#if step.state === 'done'}<span class="sr-only">Done</span>{/if}
					</span>
				</div>
				{#if step.sub}<p class="text-muted-foreground truncate text-xs leading-4 tabular-nums" title={step.title ?? step.sub}>{step.sub}</p>{/if}
				{@render below?.(step, i)}
			</div>
		</li>
	{/each}
</ol>
