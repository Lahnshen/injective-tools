<script lang="ts">
	import InboxIcon from '$lib/icons/inbox-2-line.svelte'
	import type { Component, Snippet } from 'svelte'
	import type { SVGAttributes } from 'svelte/elements'
	import { cn } from '$lib/utils'
	import IconTile from './IconTile.svelte'

	// What a list or a page shows when it has nothing: an icon, a few words, and what to do about it when there's something
	// to do.
	// Props: title (four words or fewer), icon? (what the list would hold), body? (one sentence), action? (snippet, e.g. a
	// Button), class?.
	interface Props {
		title: string
		icon?: Component<SVGAttributes<SVGSVGElement>>
		body?: string
		action?: Snippet
		class?: string
	}
	let { title, icon = InboxIcon, body, action, class: className = '' }: Props = $props()
</script>

<div class={cn('flex flex-col items-center justify-center px-4 py-8 text-center', className)}>
	<IconTile {icon} size="lg" />
	<p class="mt-2.5 font-medium">{title}</p>
	{#if body}<p class="text-muted-foreground mt-0.5 max-w-xs text-xs leading-4">{body}</p>{/if}
	{#if action}<div class="mt-3">{@render action()}</div>{/if}
</div>
