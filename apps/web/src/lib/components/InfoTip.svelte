<script lang="ts">
	import InfoIcon from '$lib/icons/information-line.svelte'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { cn } from '$lib/utils'

	// An Info icon whose tooltip holds a longer explanation, so the line beside it stays short. Toggleable, so a tap opens
	// it on touch screens. Use it instead of a paragraph of help text.
	// Props: text, label? (the icon's accessible name; default "More info"), class? (on the icon's button).
	let { text, label = 'More info', class: className = '' }: { text: string; label?: string; class?: string } = $props()
</script>

<Tooltip toggleable>
	<!-- type=button: inside a form the icon must never submit it. The zero-width character gives the icon the baseline of
	     the text beside it, so it doesn't push that text up or down, and the margins keep it from making the line taller;
	     gap-0, or ui-sdk's gap after it moves the icon aside. -->
	<TooltipTrigger
		type="button"
		aria-label={label}
		class={cn(
			'text-muted-foreground hover:text-foreground focus-visible:ring-ring -my-0.5 inline-flex size-4 shrink-0 items-center justify-center gap-0 rounded-sm border-0 bg-transparent p-0 outline-none hover:bg-transparent focus-visible:ring-2',
			className,
		)}
	>
		&#8203;<InfoIcon class="size-3.5" aria-hidden="true" />
	</TooltipTrigger>
	<TooltipContent
		class="tooltip"
	>
		{text}
	</TooltipContent>
</Tooltip>
