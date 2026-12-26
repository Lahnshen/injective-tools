<script lang="ts">
	import { goto } from '$app/navigation'
	import SearchField from '$lib/components/SearchField.svelte'
	import { parseAccount } from '$lib/features/portfolio/address'

	// The bar's field: an inj1… or 0x… address opens its approvals (/approvals?address=…), read-only.
	let text = $state('')
	let invalid = $state(false)

	function submit(event: SubmitEvent) {
		event.preventDefault()
		const account = parseAccount(text)
		invalid = !account
		if (!account) return
		text = ''
		void goto(`/approvals?address=${account.injective}`)
	}
</script>

<form class="relative w-72 min-w-0 max-sm:w-full" onsubmit={submit}>
	<SearchField
		size="sm"
		mono
		placeholder="Check any address"
		label="Check any address: inj1… or 0x…"
		aria-invalid={invalid}
		bind:value={text}
		oninput={() => (invalid = false)}
	/>
	{#if invalid}<p class="text-destructive overlay absolute top-full right-0 z-10 mt-1 px-2 py-1 text-xs whitespace-nowrap">Not an inj1… or 0x… address</p>{/if}
</form>
