<script lang="ts">
	import { short } from '$lib/format'
	import { parseRecipient } from '../address'

	// The recipient of a send, typed as inj1… or 0x…, in a tile like an amount's (AmountInput): the label and, beside it, the
	// same account's other form or what's wrong (so the tile never grows), then the address. Every dialog that sends uses it.
	// Props: bind:text, refused? (why this recipient can't have it, when it is a good address).
	let { text = $bindable(''), refused }: { text: string; refused?: string } = $props()

	const typed = $derived(text.trim())
	const recipient = $derived(parseRecipient(typed))
	const problem = $derived(!typed ? undefined : typeof recipient === 'string' ? recipient : refused)
	const other = $derived(typeof recipient === 'string' || !recipient.evm ? undefined : /^0x/.test(typed) ? short(recipient.inj, 10, 6) : short(recipient.evm, 8, 6))
</script>

<!-- Its edge shows the focus, or that the address is wrong. -->
<label class={['tile block p-3 inset-ring transition-shadow', problem ? 'inset-ring-destructive' : 'has-[input:focus]:inset-ring-ring inset-ring-transparent']}>
	<span class="text-muted-foreground flex h-4 items-center justify-between gap-3 text-xs leading-4">
		Recipient
		{#if problem}
			<span class="text-destructive min-w-0 truncate" title={problem}>{problem}</span>
		{:else if other}
			<span class="min-w-0 truncate">Same account as <span class="font-mono">{other}</span></span>
		{/if}
	</span>
	<input
		data-autofocus
		class="placeholder:text-muted-foreground/50 mt-1.5 block h-6 w-full min-w-0 bg-transparent font-mono text-sm outline-none"
		placeholder="inj1… or 0x…"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		aria-invalid={!!problem}
		bind:value={text}
	/>
</label>
