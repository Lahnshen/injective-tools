<script lang="ts">
	import Modal from '$lib/components/Modal.svelte'
	import AcceptTerms from './AcceptTerms.svelte'

	// Asked before anything can be used: the gist of the terms, and agreeing to them. Nothing else closes it.
	let { open }: { open: boolean } = $props()

	const GIST = [
		['You are responsible for everything you do here', 'You sign every transaction yourself. Nobody can stop it or undo it for you.'],
		['You can lose everything you put in', 'Prices, leverage, bridges and contracts can all go wrong, and anyone can create a token.'],
		['The app comes as is', 'What it shows can be wrong, and any site can be attacked. Check what your wallet shows before you sign.'],
		['We are not liable for your losses', 'That’s everyone who makes, runs or shares the app. It gives no advice, and it isn’t run by Injective Labs or the protocols in it.'],
	]
</script>

<Modal {open} closable={false} title="Before you start">
	<ul class="flex flex-col gap-2.5">
		{#each GIST as [what, why] (what)}
			<li>
				<p class="leading-5 font-medium">{what}</p>
				<p class="text-muted-foreground text-xs leading-4">{why}</p>
			</li>
		{/each}
	</ul>
	<AcceptTerms linked class="mt-4" />
</Modal>
