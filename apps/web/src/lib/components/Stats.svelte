<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'

	// A page's figures: one box, a Stat in each cell, a hairline between them; two abreast where it's narrow (a phone, a side
	// column). It goes by its own width, and never leaves one cell alone on a row.
	// Props: class? (of the grid), children (Stats).
	let { class: className = '', children }: { class?: string; children: Snippet } = $props()
</script>

<div class="@container">
	<div
		class={cn(
			// The hairlines are the gaps: the box behind the cells is the lines' colour.
			'surface bg-border bg-clip-padding grid h-full grid-cols-2 gap-px overflow-clip @min-[30rem]:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]',
			// Two abreast: an odd one out takes the whole width.
			'@max-[30rem]:[&>:last-child:nth-child(odd)]:col-span-2',
			// More than fit on one line: four make 2 + 2, five 3 + 2, six 3 + 3.
			'@min-[30rem]:@max-[40rem]:has-[>:nth-child(4):last-child]:grid-cols-2',
			'@min-[30rem]:@max-[56rem]:has-[>:nth-child(5):last-child]:grid-cols-6 @min-[30rem]:@max-[56rem]:[&:has(>:nth-child(5):last-child)>*]:col-span-2 @min-[30rem]:@max-[56rem]:[&:has(>:nth-child(5):last-child)>:nth-child(n+4)]:col-span-3',
			'@min-[30rem]:@max-[60rem]:has-[>:nth-child(6):last-child]:grid-cols-3',
			className,
		)}
	>
		{@render children()}
	</div>
</div>
