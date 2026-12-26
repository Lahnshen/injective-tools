<script lang="ts">
	import ChevronRightIcon from '$lib/icons/arrow-right-s-line.svelte'
	import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/svelte/collapsible'
	import CopyButton from './CopyButton.svelte'

	// One collapsible text block of the Code view (a source file, the ABI): a header row with the file's name (its folder
	// muted after it, so a long path never hides the name), a muted meta, a copy button; open, the text in a mono <pre>
	// that scrolls inside. The text is only rendered while open. Full width in the column: its text starts on the page's line.
	// Props: path (file path or title), text, meta? (e.g. "120 lines"), copyLabel (default "file"), open? (default false).
	interface Props {
		path: string
		text: string
		meta?: string
		copyLabel?: string
		open?: boolean
	}
	let { path, text, meta, copyLabel = 'file', open = $bindable(false) }: Props = $props()

	const slash = $derived(path.lastIndexOf('/'))
	const name = $derived(path.slice(slash + 1))
	const folder = $derived(slash > 0 ? path.slice(0, slash) : '')
</script>

<Collapsible bind:open>
	<div class="hover:bg-foreground/[0.04] flex h-9 items-center gap-1 pr-2">
		<!-- min-h-0 and the resets: ui-sdk's default look gives a collapsible trigger a 32px minimum height and a fill. -->
		<CollapsibleTrigger
			class="focus-visible:ring-ring text-foreground flex h-full min-h-0 min-w-0 flex-1 items-center gap-1.5 rounded-none border-0 bg-transparent py-0 pr-1 pl-3 text-left text-xs outline-none hover:bg-transparent focus-visible:ring-2 focus-visible:ring-inset"
		>
			<ChevronRightIcon class={['text-muted-foreground size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90']} aria-hidden="true" />
			<span class="min-w-0 truncate font-mono" title={path}>{name}{#if folder}<span class="text-muted-foreground ml-1.5">{folder}</span>{/if}</span>
			{#if meta}<span class="text-muted-foreground ml-auto shrink-0 pl-2 tabular-nums">{meta}</span>{/if}
		</CollapsibleTrigger>
		<CopyButton {text} label={copyLabel} />
	</div>
	<CollapsiblePanel class="border-t p-0">
		<pre class="max-h-[28rem] overflow-auto px-3 py-2.5 font-mono text-[11px] leading-4 [tab-size:4]">{text}</pre>
	</CollapsiblePanel>
</Collapsible>
