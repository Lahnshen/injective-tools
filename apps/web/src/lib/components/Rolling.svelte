<script lang="ts">
	import { cn } from '$lib/utils'

	// A number that rolls to its next value, digit by digit: a figure that changes while you look (a block's height, a net
	// worth, rewards coming in). What isn't a digit stays put. Its digits are as wide as each other, so nothing around it moves.
	// Props: value (text: "197,419,734", "$12,304.51"), class?.
	let { value, class: className = '' }: { value: string; class?: string } = $props()

	// From the right: a digit keeps its column when the number grows ("999" to "1,000").
	const chars = $derived([...value].reverse())
</script>

<!-- What's read out and copied is the number itself, not the columns of digits. No white space between the two: it would
     show, as a gap before the first digit. -->
<span class={cn('whitespace-nowrap tabular-nums', className)}
	><span class="sr-only">{value}</span><span class="inline-flex flex-row-reverse select-none" aria-hidden="true">
		{#each chars as char, i (i)}
			{#if char >= '0' && char <= '9'}
				<!-- The hidden digit gives the column its width and its baseline. clip-path, not overflow: that would move the baseline. -->
				<span class="relative inline-block [clip-path:inset(0)]">
					<span class="invisible">0</span>
					<span class="absolute inset-x-0 top-0 transition-transform duration-300 ease-out" style:transform="translateY({-10 * Number(char)}%)">
						{#each '0123456789' as digit (digit)}<span class="block h-[1lh] text-center">{digit}</span>{/each}
					</span>
				</span>
			{:else}<span class="whitespace-pre">{char}</span>{/if}
		{/each}
	</span>
</span>
