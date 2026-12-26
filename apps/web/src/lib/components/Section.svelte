<script lang="ts">
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'
	import InfoTip from './InfoTip.svelte'

	// A box with a table or a list in it: a title bar with a line under it, then the rows, edge to edge. Rows pad themselves
	// with px-3, so their text lines up with the title. What's inside starts without a line of its own (the title bar has
	// it). For a form or anything else that needs padding, Card is the same box.
	// Props: title?, count? (how many it holds, muted after the title), info? (an InfoTip after the title), header? (snippet
	// instead of the title: a SegmentedTabs size="text", whose line then sits on the bar's own), actions? (snippet, on the
	// right), stack? (on a phone the actions fill a line of their own: a search above tabs, or under a title), class?,
	// children.
	interface Props {
		title?: string
		count?: number
		info?: string
		header?: Snippet
		actions?: Snippet
		stack?: boolean
		class?: string
		children: Snippet
	}
	let { title, count, info, header, actions, stack = false, class: className = '', children }: Props = $props()
</script>

<!-- overflow-clip keeps rows and header bands inside the rounded corners (not hidden: a sticky header still works). -->
<section class={cn('surface min-w-0 overflow-clip', className)}>
	{#if title || header || actions}
		<!-- wrap-reverse: tabs stay on the bottom line, where their line sits on the bar's. -->
		<div class={['flex min-h-9 flex-wrap items-center justify-between gap-x-4 border-b px-3', !header && 'py-[3px]', stack && (header ? 'max-sm:flex-wrap-reverse' : 'max-sm:pt-2 max-sm:pb-3')]}>
			{#if header}{@render header()}{:else if title}
				<div class="flex min-w-0 items-center gap-1.5">
					<h2 class="truncate leading-5 font-medium" {title}>
						{title}{#if count !== undefined}<span class="text-muted-foreground ml-1.5 font-normal tabular-nums">{count.toLocaleString('en-US')}</span>{/if}
					</h2>
					{#if info}<InfoTip text={info} label="About {title}" />{/if}
				</div>
			{/if}
			<!-- The padding only shows where they wrap onto a line of their own; without anything in it there is no such line. -->
			{#if actions}<div class={['ml-auto flex min-w-0 items-center gap-1.5 empty:hidden', header && 'py-[3px]', stack && 'max-sm:w-full max-sm:pt-2']}>{@render actions()}</div>{/if}
		</div>
	{/if}
	{@render children()}
</section>
