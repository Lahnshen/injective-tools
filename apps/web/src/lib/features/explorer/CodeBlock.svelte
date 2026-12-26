<script lang="ts">
	import { cn } from '$lib/utils'
	import CopyButton from './contract/CopyButton.svelte'

	// Raw text (JSON, input data, a log's topics, an error log, source code) in one plain monospace block on a tile (a
	// line around it instead when it sits in a tile itself), a copy button in its corner and a height limit with its own
	// scroll. Text from the chain is printed as text, never as HTML.
	// Props: text, label? (what the copy button copies, for its name; default "JSON"), wrap? (break long lines instead of
	// scrolling sideways; default true), class? (e.g. a max-h-* other than the default max-h-80).
	interface Props {
		text: string
		label?: string
		wrap?: boolean
		class?: string
	}
	let { text, label = 'JSON', wrap = true, class: className = '' }: Props = $props()
</script>

<div class="tile relative min-w-0 in-[.tile]:border in-[.tile]:bg-transparent">
	<pre
		class={cn(
			'max-h-80 overflow-auto py-2.5 pr-10 pl-3 font-mono text-[11px] leading-4 [tab-size:4]',
			wrap && 'whitespace-pre-wrap [overflow-wrap:anywhere]',
			className,
		)}>{text}</pre>
	<CopyButton {text} {label} class="absolute top-1 right-1" />
</div>
