<script lang="ts">
	import { goto } from '$app/navigation'
	import SearchField from '$lib/components/SearchField.svelte'
	import { cn } from '$lib/utils'
	import { parseAccount } from '../address'

	// "View an address": an inj1… or 0x… address opens its portfolio (/?address=…), read-only.
	// Props: size? ('sm' in a bar, default | 'md'), class?.
	let { size = 'sm', class: className = '' }: { size?: 'sm' | 'md'; class?: string } = $props()

	let text = $state('')
	let invalid = $state(false)

	function submit(event: SubmitEvent) {
		event.preventDefault()
		const account = parseAccount(text)
		invalid = !account
		if (!account) return
		text = ''
		void goto(`/?address=${account.injective}`)
	}
</script>

<form class={cn('relative min-w-0', className)} onsubmit={submit}>
	<SearchField
		{size}
		mono
		placeholder="View an address: inj1… or 0x…"
		label="View an address"
		aria-invalid={invalid}
		bind:value={text}
		oninput={() => (invalid = false)}
	/>
	<!-- Over what's under it: in the page's bar there's no room below the field. -->
	{#if invalid}<p class="tooltip text-destructive absolute top-full left-0 z-10 mt-1 text-xs whitespace-nowrap">Not an inj1… or 0x… address.</p>{/if}
</form>
