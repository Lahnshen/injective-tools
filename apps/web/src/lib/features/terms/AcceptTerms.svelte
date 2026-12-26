<script lang="ts">
	import Check from '$lib/components/Check.svelte'
	import { Button } from '$lib/components/ui/button'
	import { acceptTerms } from './terms.svelte'

	// Agreeing to the terms: a box to tick and the button under it. The privacy policy is only there to be read: it says what
	// happens, and asks for nothing.
	// Props: linked (where the terms themselves aren't: links to them), class.
	let { linked = false, class: className }: { linked?: boolean; class?: string } = $props()

	let agreed = $state(false)
</script>

{#snippet link(href: string, text: string)}
	<a {href} target="_blank" class="hover:decoration-foreground focus-visible:ring-ring rounded-sm underline underline-offset-2 outline-none focus-visible:ring-2">{text}</a>
{/snippet}

<div class={className}>
	<Check bind:checked={agreed}>
		I accept {#if linked}the {@render link('/terms', 'Terms of use')}{:else}these terms{/if} and have read the {@render link('/privacy', 'Privacy policy')}. I’m 18 or older,
		and allowed to use the app where I live.
	</Check>
	<Button size="lg" class="mt-3 w-full" disabled={!agreed} onclick={acceptTerms}>{linked ? 'Accept and continue' : 'Accept'}</Button>
</div>
