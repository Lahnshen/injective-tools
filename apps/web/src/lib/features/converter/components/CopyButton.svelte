<script lang="ts">
	import { copyText } from '$lib/clipboard'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'

	// Copies one value; a tick for a moment says it worked. Props: text, label (what it copies, for its accessible name).
	let { text, label }: { text: string; label: string } = $props()

	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined

	async function copy() {
		try {
			await copyText(text)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1200)
		} catch {
			// The browser can refuse (no focus, permissions): the value stays selectable.
		}
	}

	$effect(() => () => clearTimeout(timer))
</script>

<button
	type="button"
	class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] focus-visible:ring-ring flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-100 outline-none focus-visible:ring-2"
	aria-label="Copy {label}"
	onclick={copy}
>
	{#if copied}<CheckIcon class="text-success size-3.5" aria-hidden="true" />{:else}<CopyIcon class="size-3.5" aria-hidden="true" />{/if}
</button>
