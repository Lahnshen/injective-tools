<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import { templateCsv } from '../plan'
	import { download } from './files'
	import PasteModal from './PasteModal.svelte'

	// Ways to fill the table: Upload CSV, Paste list, the CSV template (while the table is empty), and Clear (once it isn't).
	// At the right of the recipients' title bar; on a phone, on a line of their own under the token.
	// Props: empty (no row has anything in it), same ('same' mode), onfile(file), onpaste(text, replace), onclear().
	interface Props {
		empty: boolean
		same: boolean
		onfile: (file: File) => void
		onpaste: (text: string, replace: boolean) => void
		onclear: () => void
	}
	let { empty, same, onfile, onpaste, onclear }: Props = $props()

	let fileInput: HTMLInputElement | undefined = $state()
	let pasting = $state(false)

	function chosen(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0]
		if (file) onfile(file)
		event.currentTarget.value = '' // the same file can be chosen again
	}
</script>

<!-- On a phone this is the bar's second line, as wide as the box: the words start where the token above them does. -->
<div class="flex items-center gap-1.5 max-sm:w-full max-sm:pb-3">
	<input bind:this={fileInput} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" class="hidden" onchange={chosen} />
	{#if empty}
		<Button variant="ghost" size="sm" class="text-muted-foreground max-sm:-ml-2.5" onclick={() => download('multisend-template.csv', templateCsv())}>Template</Button>
	{:else}
		<Button variant="ghost" size="sm" class="text-muted-foreground max-sm:-ml-2.5" onclick={onclear}>Clear</Button>
	{/if}
	<Button variant="outline" size="sm" class="max-sm:flex-1" onclick={() => (pasting = true)}>Paste list</Button>
	<Button variant="outline" size="sm" class="max-sm:flex-1" onclick={() => fileInput?.click()}>Upload CSV</Button>
</div>

<PasteModal bind:open={pasting} {same} {empty} onimport={onpaste} />
