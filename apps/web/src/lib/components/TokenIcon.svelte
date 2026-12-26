<script lang="ts">
	import injectiveLogo from '$lib/assets/injective.svg'
	import usdcLogo from '$lib/assets/usdc.svg'
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import { INJ_DENOM } from '$lib/injective/config'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { cn } from '$lib/utils'

	// A token's round logo, or coins on a muted disc when it has none (or it fails to load). INJ uses the Injective mark on
	// a dark disc. In a line of text all three stand on the baseline, as an image does: what's in the discs is out of the flow,
	// as a float. Not positioned: that would still show, over the "…", where the line is cut off before the logo.
	// Props: token (Token, or a denom looked up with tokenOf), size ('sm' 16px | 'md' 20px | 'lg' 28px; default 'md'), class.
	interface Props {
		token: Token | string
		size?: 'sm' | 'md' | 'lg'
		class?: string
	}
	let { token, size = 'md', class: className = '' }: Props = $props()

	const t = $derived(typeof token === 'string' ? tokenOf(token) : token)
	const box = $derived({ sm: 'size-4', md: 'size-5', lg: 'size-7' }[size])
	const src = $derived(t.logo ?? (t.verified && t.symbol === 'USDC' ? usdcLogo : undefined))

	let failed = $state(false)
	$effect(() => {
		void src
		failed = false
	})
</script>

{#if t.denom === INJ_DENOM}
	<!-- The mark is white: it needs its brand-dark disc in both themes. -->
	<span class={cn('inline-block shrink-0 rounded-full bg-neutral-950 ring-1 ring-white/15 ring-inset', box, className)} aria-hidden="true">
		<img src={injectiveLogo} alt="" class="float-left m-[20%] size-[60%]" />
	</span>
{:else if src && !failed}
	<img {src} alt="" loading="lazy" decoding="async" class={cn('bg-muted inline-block shrink-0 rounded-full object-cover', box, className)} onerror={() => (failed = true)} />
{:else}
	<span class={cn('bg-muted text-muted-foreground inline-block shrink-0 rounded-full', box, className)} aria-hidden="true">
		<CoinsIcon class="float-left m-[20%] size-[60%]" />
	</span>
{/if}
