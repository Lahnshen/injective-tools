<script lang="ts">
	import AlertIcon from '$lib/icons/alert-line.svelte'
	import InfoIcon from '$lib/icons/information-line.svelte'
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'

	// Something the user should read before acting, in a box of its own with an icon: 'info', 'warning' or 'destructive'.
	// One sentence; a longer explanation goes in an InfoTip. Props: tone? (default 'info'), action? (a snippet: the button
	// that settles it, size xs, at the right), class?, children.
	interface Props {
		tone?: 'info' | 'warning' | 'destructive'
		action?: Snippet
		class?: string
		children: Snippet
	}
	let { tone = 'info', action, class: className = '', children }: Props = $props()

	const box = {
		info: 'bg-foreground/[0.02]',
		warning: 'border-warning/20 bg-warning/[0.07]',
		destructive: 'border-destructive/25 bg-destructive/[0.08]',
	}
	const mark = { info: 'text-muted-foreground', warning: 'text-warning', destructive: 'text-destructive' }
	const Icon = $derived(tone === 'info' ? InfoIcon : AlertIcon)
</script>

<div class={cn('flex gap-2 rounded-md border px-3 py-2 text-xs leading-4', action && 'items-center', box[tone], className)}>
	<Icon class={['size-4 shrink-0', mark[tone]]} aria-hidden="true" />
	<div class="text-foreground/85 min-w-0 flex-1 break-words">{@render children()}</div>
	{#if action}<div class="-my-0.5 ml-1 shrink-0">{@render action()}</div>{/if}
</div>
