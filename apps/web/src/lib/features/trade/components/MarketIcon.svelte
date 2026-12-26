<script lang="ts">
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { cn } from '$lib/utils'
	import { baseToken, quoteToken, type Market } from '../markets'

	// A market's icon: the base token's logo, with the quote token's tucked at the corner for spot pairs.
	// Props: market, size? ('sm' 16px, in a status line | 'md' 20px | 'lg' 24px, for table rows; default 'md'), class?.
	let { market, size = 'md', class: className = '' }: { market: Market; size?: 'sm' | 'md' | 'lg'; class?: string } = $props()
</script>

<span class={cn('relative inline-flex shrink-0', className)}>
	<TokenIcon token={baseToken(market)} size={size === 'sm' ? 'sm' : 'md'} class={size === 'lg' ? 'size-6' : ''} />
	{#if market.kind === 'spot'}
		<TokenIcon token={quoteToken(market)} size="sm" class="ring-background absolute -right-1 -bottom-1 size-3 ring-2" />
	{/if}
</span>
