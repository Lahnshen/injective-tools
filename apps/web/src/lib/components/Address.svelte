<script lang="ts">
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import { copyText } from '$lib/clipboard'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { short } from '$lib/format'
	import { accountUrl } from '$lib/injective/config'
	import { cn } from '$lib/utils'

	// A shortened address (inj1abc…wxyz) with a copy button and, optionally, a link to the explorer.
	// Props: address, explorer? (true: the app's explorer page for it; a string: that URL), head?/tail? (characters
	// kept at each end; default 8 and 6), class?.
	interface Props {
		address: string
		explorer?: boolean | string
		head?: number
		tail?: number
		class?: string
	}
	let { address, explorer = false, head = 8, tail = 6, class: className = '' }: Props = $props()

	const href = $derived(typeof explorer === 'string' ? explorer : explorer ? accountUrl(address) : undefined)
	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined

	async function copy() {
		try {
			await copyText(address)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1500)
		} catch {
			// Clipboard access can be refused (no focus, permissions): the address stays selectable.
		}
	}

	$effect(() => () => clearTimeout(timer))

	const iconButton =
		'text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-5 h-5 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0 outline-none hover:bg-transparent focus-visible:ring-2'
</script>

<span class={cn('inline-flex min-w-0 items-center gap-1', className)}>
	<span class="truncate font-mono text-[12px]" title={address}>{short(address, head, tail)}</span>
	<Tooltip closeOnPress={false}>
		<TooltipTrigger aria-label="Copy address" class={iconButton} onclick={copy}>
			{#if copied}<CheckIcon class="text-success size-3.5" aria-hidden="true" />{:else}<CopyIcon class="size-3.5" aria-hidden="true" />{/if}
		</TooltipTrigger>
		<TooltipContent class="tooltip">{copied ? 'Copied' : 'Copy address'}</TooltipContent>
	</Tooltip>
	{#if href}
		<!-- The app's own explorer opens in place; another site in a new tab. -->
		<a {href} target={href.startsWith('/') ? undefined : '_blank'} rel={href.startsWith('/') ? undefined : 'noreferrer'} class={cn(iconButton, 'no-underline')} aria-label="View on explorer" title="View on explorer">
			<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
		</a>
	{/if}
</span>
