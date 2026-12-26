<script lang="ts">
	import CodeIcon from '$lib/icons/code-s-slash-line.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import { Button } from '$lib/components/ui/button'
	import CodeBlock from '../CodeBlock.svelte'

	// "Raw" in a page's bar: the transaction as its source gave it, as JSON in a dialog, with a copy button.
	// Props: value (anything JSON can hold; bigints are written as decimal strings), title? (the dialog's).
	let { value, title = 'Raw transaction' }: { value: unknown; title?: string } = $props()

	let open = $state(false)
	const text = $derived(open ? JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2) : '')
</script>

<Button variant="outline" size="sm" onclick={() => (open = true)}><CodeIcon aria-hidden="true" />Raw</Button>
<Modal bind:open {title} class="w-[min(100%-1.5rem,40rem)]">
	<CodeBlock {text} class="max-h-[70vh]" />
</Modal>
