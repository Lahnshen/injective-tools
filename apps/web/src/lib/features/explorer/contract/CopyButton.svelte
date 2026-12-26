<script lang="ts">
	import { copyText } from '$lib/clipboard'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { cn } from '$lib/utils'

	// A size-7 ghost icon button that copies a text (a source file, the ABI), with a tooltip; a check for a moment after.
	// Props: text, label (what it copies, for its name: "Copy {label}"), class?.
	let { text, label, class: className = '' }: { text: string; label: string; class?: string } = $props()

	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined

	async function copy() {
		try {
			await copyText(text)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1500)
		} catch {
			// Clipboard access can be refused (no focus, permissions): nothing else to do.
		}
	}

	$effect(() => () => clearTimeout(timer))
</script>

<Tooltip closeOnPress={false}>
	<TooltipTrigger
		type="button"
		aria-label="Copy {label}"
		class={cn(
			'text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] focus-visible:ring-ring inline-flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 outline-none focus-visible:ring-2',
			className,
		)}
		onclick={copy}
	>
		{#if copied}<CheckIcon class="text-success size-3.5" aria-hidden="true" />{:else}<CopyIcon class="size-3.5" aria-hidden="true" />{/if}
	</TooltipTrigger>
	<TooltipContent class="tooltip">
		{copied ? 'Copied' : `Copy ${label}`}
	</TooltipContent>
</Tooltip>
