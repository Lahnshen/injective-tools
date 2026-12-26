<script lang="ts">
	import ArrowRightIcon from '$lib/icons/arrow-right-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import { direction } from './api'

	// The cell between From and To: In, Out or Self relative to the page's address, or a plain arrow when the list isn't
	// one address's (a token's own transfers). Props: self? (the page's address), from, to.
	let { self, from, to }: { self?: string; from: string; to: string | null | undefined } = $props()

	const LABEL = { in: ['In', 'success'], out: ['Out', 'neutral'], self: ['Self', 'neutral'] } as const
	const way = $derived(self ? direction(self, from, to) : undefined)
</script>

{#if way}
	{@const [label, tone] = LABEL[way]}
	<Badge {tone} class="w-10 justify-center">{label}</Badge>
{:else}
	<ArrowRightIcon class="text-muted-foreground mx-auto size-3.5" aria-label="to" />
{/if}
