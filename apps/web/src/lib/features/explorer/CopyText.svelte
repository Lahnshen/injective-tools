<script lang="ts">
	import CheckIcon from '$lib/icons/check-line.svelte'
	import { copyText } from '$lib/clipboard'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { cn } from '$lib/utils'
	import { LINK } from './links'

	// A hash or address in full (it wraps rather than truncate, so a phone shows all of it), optionally a link inside the
	// explorer, with a copy button. Like $lib/components/Address, which only shortens and copies addresses.
	// Props: text, href?, label? (what the copy button copies, for its name; default "address"), class?.
	let { text, href, label = 'address', class: className = '' }: { text: string; href?: string; label?: string; class?: string } = $props()

	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined

	async function copy() {
		try {
			await copyText(text)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1500)
		} catch {
			// Clipboard access can be refused (no focus, permissions): the text stays selectable.
		}
	}

	$effect(() => () => clearTimeout(timer))
</script>

<span class={cn('font-mono text-xs leading-5 [overflow-wrap:anywhere]', className)}>
	{#if href}<a {href} class={LINK}>{text}</a>{:else}{text}{/if}
	<Tooltip closeOnPress={false}>
		<TooltipTrigger
			aria-label="Copy {label}"
			class="text-muted-foreground hover:text-foreground focus-visible:ring-ring -my-0.5 ml-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0 align-middle outline-none hover:bg-transparent focus-visible:ring-2"
			onclick={copy}
		>
			{#if copied}<CheckIcon class="text-success size-3.5" aria-hidden="true" />{:else}<CopyIcon class="size-3.5" aria-hidden="true" />{/if}
		</TooltipTrigger>
		<TooltipContent class="tooltip font-sans">
			{copied ? 'Copied' : `Copy ${label}`}
		</TooltipContent>
	</Tooltip>
</span>
