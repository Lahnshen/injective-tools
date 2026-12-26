<script lang="ts">
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { copycat } from '$lib/tokens/copycat'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { tokenInfo } from '../describe/lookups'

	// A change of a token amount: "+10.49 USDC" in the gains' colour, "−2 INJ" in the losses', its logo before it and,
	// with `usd`, what it's worth after it, muted. A shimmer while a token the registry doesn't know is looked up.
	// Props: denom, amount (base units, signed), usd? (show the worth), tone? (false: no colour, for a fee), icon?, sign?
	// (false: an amount on its own, "2 INJ", as on a flow's edge).
	interface Props {
		denom: string
		amount: bigint
		usd?: boolean
		tone?: boolean
		icon?: boolean
		sign?: boolean
	}
	let { denom, amount, usd = false, tone = true, icon = true, sign = true }: Props = $props()

	let looked = $state.raw<Token>()
	$effect(() => {
		const d = denom
		let live = true
		if (tokens.byDenom[d]) return
		tokenInfo(d).then((t) => live && (looked = t), () => {})
		return () => (live = false)
	})

	const token = $derived(tokens.byDenom[denom] ?? looked)
	const size = $derived(amount < 0n ? -amount : amount)
	const worth = $derived(usd ? usdValue(denom, size) : undefined)
</script>

{#if !token}
	<span class="skeleton inline-block h-3.5 w-20 rounded align-middle" aria-hidden="true"></span>
{:else}
	{@const whole = toHuman(size, token.decimals)}
	{@const mark = sign ? (amount < 0n ? '−' : '+') : ''}
	<span class="inline-flex items-baseline gap-1.5 whitespace-nowrap tabular-nums">
		<span class={[sign && tone && amount > 0n && 'text-long', sign && tone && amount < 0n && 'text-short']} title="{mark}{whole} {denom}">
			{#if icon}<TokenIcon {token} size="sm" class="mr-1 size-3.5 align-[-2px]" />{/if}{mark}{fmtSmall(whole)}
			<span class={copycat(token) ? 'text-warning' : undefined}>{token.symbol}</span>
		</span>
		{#if worth !== undefined && worth >= 0.01}<span class="text-muted-foreground text-xs">{fmtUsd(worth)}</span>{/if}
	</span>
{/if}
