<script lang="ts">
	import XIcon from '$lib/icons/close-line.svelte'
	import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/svelte/dialog'
	import type { Snippet } from 'svelte'
	import { cn } from '$lib/utils'

	// A dialog over the page: title and close button on top, then the content. Its button, full width, ends the content; it
	// needs no Cancel: Escape, a press outside and the close button close it, and the focus returns to where it was.
	// Give a form's first field data-autofocus; on a phone the dialog itself takes the focus, so no keyboard jumps up.
	// Props: bind:open, title, description?, children, size ('sm' 22rem | 'md' 28rem | 'lg' 42rem; default 'md'),
	// dismissible (default true; false while closing by accident would stop something: then only the close button does),
	// closable (default true; false for what has to be answered first: no close button either),
	// class (on the panel), bodyClass (on the scrolling body; default padding px-4 pb-4).
	interface Props {
		open: boolean
		title: string
		description?: string
		size?: 'sm' | 'md' | 'lg'
		dismissible?: boolean
		closable?: boolean
		class?: string
		bodyClass?: string
		children: Snippet
	}
	let { open = $bindable(false), title, description, size = 'md', dismissible = true, closable = true, class: className = '', bodyClass = 'px-4 pb-4', children }: Props = $props()

	// On a phone every one is as wide as the page's boxes.
	const width = $derived({ sm: 'w-[min(100%-1.5rem,22rem)] max-[28rem]:w-[calc(100%-1.5rem)]', md: 'w-[min(100%-1.5rem,28rem)]', lg: 'w-[min(100%-1.5rem,42rem)]' }[size])
</script>

<!-- In the body, outside any form it's opened from: Enter in one of its fields must not submit that form. -->
<Dialog bind:open dismissible={dismissible && closable} container={document.body}>
	<DialogBackdrop class="bg-black/50 transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0" />
	<DialogContent
		class={cn(
			'overlay shadow-modal flex max-h-[min(100dvh-2rem,40rem)] flex-col gap-0 overflow-hidden p-0',
			'transition-[opacity,scale] duration-140 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0',
			width,
			className,
		)}
	>
		<!-- The close button (28px) sits centred on the title's 24px line. -->
		<div class="flex shrink-0 items-start justify-between gap-3 px-4 pt-3 pb-2.5">
			<div class="min-w-0">
				<DialogTitle class="text-sm leading-6 font-medium">{title}</DialogTitle>
				{#if description}<DialogDescription class="text-muted-foreground mt-0.5 text-xs leading-4">{description}</DialogDescription>{/if}
			</div>
			{#if closable}
				<DialogClose
					aria-label="Close"
					class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring -my-0.5 -mr-1.5 size-7 shrink-0 rounded-md border-0 bg-transparent p-0 outline-none focus-visible:ring-2"
				>
					<XIcon class="size-4" aria-hidden="true" />
				</DialogClose>
			{/if}
		</div>
		<div class={cn('min-h-0 flex-1 overflow-y-auto', bodyClass)}>
			{@render children()}
		</div>
	</DialogContent>
</Dialog>
