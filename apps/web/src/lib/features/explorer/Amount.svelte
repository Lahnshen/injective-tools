<script lang="ts">
	import { fmtRaw, toHuman } from '$lib/format'
	import { copycat } from '$lib/tokens/copycat'
	import { tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import type { Coin } from './api'

	// A coin ({ denom, amount } in base units) as "1.5 INJ", the exact amount and denom in its title. DecCoins carry a
	// fraction of a base unit ("12.000000000000000000"): that dust is dropped. A shimmer until the token list is in, rather
	// than an amount in base units. An unlisted token with a listed token's symbol has it in the warning colour.
	let { coin }: { coin: Coin } = $props()

	const waiting = $derived(!tokens.loaded && !tokens.error && !tokens.byDenom[coin.denom])

	const token = $derived(tokenOf(coin.denom))
	const raw = $derived(coin.amount.split('.')[0] || '0')
</script>

{#if waiting}
	<span class="skeleton inline-block h-3.5 w-20 rounded align-middle"></span>
{:else}
	{@const fake = copycat(token)}
	<span class="whitespace-nowrap tabular-nums" title="{toHuman(raw, token.decimals)} {coin.denom}{fake ? ` (not the listed ${token.symbol})` : ''}"
		>{fmtRaw(raw, token.decimals)} <span class={fake ? 'text-warning' : undefined}>{token.symbol}</span></span
	>
{/if}
