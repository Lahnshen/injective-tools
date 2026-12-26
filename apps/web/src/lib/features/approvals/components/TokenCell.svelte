<script lang="ts">
	import type { Snippet } from 'svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import ImageIcon from '$lib/icons/image-line.svelte'
	import { short } from '$lib/format'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import type { Approval } from '../types'

	// What an approval is on: a token's logo, symbol and name, or an NFT collection's name with the picture icon.
	// Props: approval, phone? (the second line on a phone instead: the spender, whose column a phone hides).
	let { approval: a, phone }: { approval: Approval; phone?: Snippet } = $props()

	const listed = $derived(a.denom ? tokens.byDenom[a.denom] : undefined)
	const symbol = $derived(listed?.symbol ?? a.symbol ?? short(a.token, 6, 4))
	const name = $derived(listed?.name ?? a.name ?? '')
	/** For TokenIcon: the listed token, or what the API read on chain (no logo: the coins icon). */
	const token = $derived<Token>(listed ?? { denom: a.denom ?? a.token, symbol, name, decimals: a.decimals ?? 0, kind: a.kind === 'cw20' ? 'cw20' : 'evm', verified: false, sources: [] })
	const nft = $derived(a.kind === 'operator')
</script>

<div class="flex min-w-0 items-center gap-2.5">
	{#if nft}<IconTile icon={ImageIcon} size="sm" />{:else}<TokenIcon {token} size="lg" class="size-6" />{/if}
	<div class="min-w-0 leading-4">
		<p class="truncate font-medium" title={nft ? a.token : (a.denom ?? a.token)}>{nft ? name || symbol : symbol}</p>
		<p class="text-muted-foreground truncate text-xs">
			<span class={phone && 'max-sm:hidden'}>{nft ? (name ? (a.symbol ?? '') : '') : name}</span>
			{#if phone}<span class="sm:hidden">{@render phone()}</span>{/if}
		</p>
	</div>
</div>
