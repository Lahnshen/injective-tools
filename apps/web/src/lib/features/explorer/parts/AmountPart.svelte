<script lang="ts">
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtSmall, toHuman } from '$lib/format'
	import { copycat } from '$lib/tokens/copycat'
	import { tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { tokenInfo } from '../describe/lookups'

	// A token amount in a sentence: logo, number, symbol ("1.5 INJ"); the exact amount and denom in its title. `amount`
	// is in base units (a DecCoin's fraction of a base unit is dropped), or in whole tokens when `human`. A shimmer while
	// a token the registry doesn't know is looked up, rather than an amount in base units. An unlisted token that
	// uses a listed token's symbol (a fake INJ) has its symbol in the warning colour.
	// Props: denom, amount, human?, logo? (default true; a price has none), plain? (the symbol muted: in a table or a row).
	let { denom, amount, human = false, logo = true, plain = false }: { denom: string; amount: string; human?: boolean; logo?: boolean; plain?: boolean } = $props()

	let looked = $state.raw<Token>()
	$effect(() => {
		const d = denom
		let live = true
		looked = undefined
		tokenInfo(d).then(
			(t) => live && (looked = t),
			() => live && (looked = tokenOf(d)),
		)
		return () => (live = false)
	})

	const token = $derived(tokens.byDenom[denom] ?? looked)
	/** The amount in whole tokens, exact; undefined when it isn't a number (shown as given). */
	const whole = $derived.by(() => {
		if (!token) return
		const text = amount.trim()
		if (human) return /^-?\d+(\.\d+)?$/.test(text) ? text : undefined
		const int = /^(-?\d+)(\.\d+)?$/.exec(text)?.[1]
		return int === undefined ? undefined : toHuman(int, token.decimals)
	})
</script>

{#if !token}
	<span class="skeleton inline-block h-3.5 w-20 rounded align-middle" aria-hidden="true"></span>
{:else}
	{@const fake = copycat(token)}
	<!-- The logo stands in the middle of the text and is as big as it: the figure and the symbol keep the line's baseline. -->
	<span class="inline-flex items-baseline gap-[0.3em] whitespace-nowrap tabular-nums" title="{whole ?? amount} {denom}{fake ? ` (not the listed ${token.symbol})` : ''}">
		{#if logo}<TokenIcon {token} size="sm" class="size-[1.15em] self-center" />{/if}
		<span>{whole === undefined ? amount : fmtSmall(whole)} <span class={fake ? 'text-warning' : plain ? 'text-muted-foreground' : undefined}>{token.symbol}</span></span>
	</span>
{/if}
