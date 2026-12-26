<script lang="ts">
	import { copyText } from '$lib/clipboard'
	import { short } from '$lib/format'

	// An id nobody reads out, in a sentence or a table: an order's hash, the id a client gave it. Short, whole on hover, and
	// a click copies it. Props: text, title? (on hover instead of the whole id).
	let { text, title }: { text: string; title?: string } = $props()

	const LONGEST = 18
	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined
	$effect(() => () => clearTimeout(timer))

	async function copy() {
		try {
			await copyText(text)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1200)
		} catch {
			// Clipboard access can be refused (no focus, permissions): the whole id is in the title.
		}
	}
</script>

<!-- Both words take the same place, so nothing beside it moves when one stands in for the other. -->
<button type="button" class="hover:text-foreground focus-visible:ring-ring relative z-10 inline-grid cursor-copy rounded-sm font-mono text-[0.92em] outline-none focus-visible:ring-2" title={title ?? text} aria-label="Copy {text}" onclick={copy}>
	<span class={['col-start-1 row-start-1', copied && 'invisible']}>{text.length > LONGEST ? short(text, 8, 4) : text}</span>
	<span class={['text-success col-start-1 row-start-1 text-center', !copied && 'invisible']} aria-live="polite">{copied ? 'Copied' : ''}</span>
</button>
