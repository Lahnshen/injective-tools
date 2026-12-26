<script lang="ts">
	import { copycat } from '$lib/tokens/copycat'
	import { symbolOf, tokenView, type BsTokenLike } from './evm-token'

	// An EVM token's symbol (symbolOf). One that takes a listed token's symbol without being that token has it in the
	// warning colour, and says so in its title.
	// Props: token (Blockscout's), class?.
	let { token, class: className }: { token: BsTokenLike; class?: string } = $props()

	const fake = $derived(copycat(tokenView(token)))
</script>

<span class={[fake && 'text-warning', className]} title={fake ? `Not the listed ${symbolOf(token)}` : undefined}>{symbolOf(token)}</span>
