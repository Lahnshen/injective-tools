<script lang="ts">
	import Modal from '$lib/components/Modal.svelte'
	import { Button } from '$lib/components/ui/button'

	// "Paste list": a box for a whole list, one recipient per line, that replaces the table or adds to it.
	// Props: bind:open, same ('same' mode: lines are addresses), empty (the table has nothing to keep: one button),
	// onimport(text, replace).
	interface Props {
		open: boolean
		same: boolean
		empty: boolean
		onimport: (text: string, replace: boolean) => void
	}
	let { open = $bindable(), same, empty, onimport }: Props = $props()

	let text = $state('')

	function done(replace: boolean) {
		onimport(text, replace)
		text = ''
		open = false
	}
</script>

<Modal bind:open title="Paste list" description={same ? 'One address per line.' : 'One per line: address, amount and an optional token.'} size="lg" bodyClass="flex flex-col gap-3 px-4 pb-4">
	<textarea
		data-autofocus
		class="field h-auto min-h-48 resize-y py-2 font-mono text-xs leading-5 break-all whitespace-pre-wrap"
		rows="12"
		spellcheck="false"
		autocomplete="off"
		autocapitalize="off"
		aria-label="List"
		placeholder={same ? 'inj1…\n0x…\ninj1…' : 'inj1…, 12.5\n0x…, 3\ninj1…, 100, USDC'}
		bind:value={text}
	></textarea>
	<div class="flex gap-2">
		{#if !empty}<Button variant="outline" size="lg" class="flex-1" disabled={!text.trim()} onclick={() => done(true)}>Replace</Button>{/if}
		<Button size="lg" class="flex-1" disabled={!text.trim()} onclick={() => done(empty)}>Add</Button>
	</div>
</Modal>
