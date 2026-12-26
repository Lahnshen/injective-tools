<script lang="ts">
	import { cn } from '$lib/utils'
	import { VOTE } from '../status'
	import type { Vote } from '../types'

	// A vote as its option's word in its colour ("Yes"); a split vote names each option with its share ("Yes 70%, No 30%").
	// Props: vote, class?.
	let { vote, class: className = '' }: { vote: Pick<Vote, 'options'>; class?: string } = $props()

	const pct = (weight: number) => `${Math.round(weight * 100)}%`
</script>

<span class={cn('whitespace-nowrap tabular-nums', className)}>
	{#if vote.options.length === 1}
		<span class={VOTE[vote.options[0]!.option].text}>{VOTE[vote.options[0]!.option].label}</span>
	{:else}
		{#each vote.options as o, i (o.option)}{#if i}, {/if}<span class={VOTE[o.option].text}>{VOTE[o.option].label} {pct(o.weight)}</span>{/each}
	{/if}
</span>
