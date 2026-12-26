<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import Spark from '$lib/components/charts/Spark.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtPrice } from '$lib/format'
	import { accountUrl } from '$lib/injective/config'
	import { copycat } from '$lib/tokens/copycat'
	import { dayChange, dayLine, dayPrice, keepDays } from '$lib/tokens/day.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'

	// One side of the swap, under the form or the chart, in two lines: the token over its id (copied by a click, with a link to
	// it in the app's explorer), its last 24 hours, its price over what that came to. A click shows it in the chart.
	// Props: token, active (the chart shows it), onshow? (shows it in the chart; without it the card isn't a button), class?.
	interface Props {
		token: Token
		active?: boolean
		onshow?: () => void
		class?: string
	}
	let { token, active = false, onshow, class: className = '' }: Props = $props()

	keepDays(() => [token.denom])
	const loading = $derived(!tokens.loaded && !tokens.error && !tokens.byDenom[token.denom])
	const listed = $derived(!!tokens.byDenom[token.denom])
	const line = $derived(dayLine(token.denom))
	const change = $derived(dayChange(token.denom))
	const price = $derived(tokens.prices[token.denom] ?? dayPrice(token.denom) ?? token.priceUsd)

	/** The id people copy (the contract, for a token that has one) and its page in the explorer. INJ's is its name: none. */
	const id = $derived.by(() => {
		const t = token
		const contract = t.kind === 'cw20' ? (t.cw20 ?? t.denom.replace(/^cw20:/, '')) : (t.erc20 ?? (t.denom.startsWith('erc20:') ? t.denom.slice(6) : t.cw20))
		const text = t.kind === 'evm' || t.kind === 'cw20' || t.launchpad || t.denom.startsWith('erc20:') ? (contract ?? t.denom) : t.denom
		return text === t.symbol.toLowerCase() ? undefined : { text, href: contract ? accountUrl(contract) : undefined }
	})
</script>

<div class={['surface @container relative transition-colors duration-100', active && 'border-foreground/30', className]}>
	{#if onshow && !loading}
		<!-- The whole card; the id's own button and link lie over it. -->
		<button
			type="button"
			class="hover:bg-foreground/[0.03] focus-visible:ring-ring absolute inset-0 rounded-lg transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-inset"
			aria-pressed={active}
			aria-label="Show {token.symbol} in the chart"
			onclick={onshow}
		></button>
	{/if}
	<div class={['flex min-w-0 items-center gap-2.5 px-3 py-2.5', onshow && 'pointer-events-none relative']} aria-busy={loading}>
		{#if loading}
			<span class="skeleton size-7 shrink-0 rounded-full"></span>
			<span class="flex h-[34px] flex-col justify-center gap-2"><span class="skeleton h-2.5 w-12 rounded-sm"></span><span class="skeleton h-2.5 w-24 rounded-sm"></span></span>
		{:else}
			<TokenIcon {token} size="lg" />
			<div class="flex min-w-0 flex-col gap-0.5">
				<div class="flex min-w-0 items-center gap-1.5 leading-4">
					<span class="truncate font-medium" title={token.name}>{token.symbol}</span>
					{#if !listed}<Badge tone="warning">Not listed</Badge>{:else if copycat(token)}<Badge tone="warning" title="Named like a listed token, but another one">Look-alike</Badge>{/if}
				</div>
				<div class="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs leading-4">
					<!-- Little room: the id, which is what people copy. -->
					<span class={['truncate', id && '@max-[27rem]:hidden']}>{token.name}</span>
					{#if id}<Address address={id.text} explorer={id.href ?? false} head={6} tail={4} class="pointer-events-auto h-4 shrink-0" />{/if}
				</div>
			</div>
			<div class="ml-auto h-7 w-full max-w-40 min-w-0 flex-1">
				{#if line === undefined}
					<span class="skeleton block size-full rounded-sm"></span>
				{:else if line && line.length > 1}
					<Spark values={line} fill width={160} height={28} label="{token.symbol}, last 24 hours" />
				{/if}
			</div>
			<div class="flex shrink-0 flex-col items-end gap-0.5 leading-4 tabular-nums">
				{#if price !== undefined}<Rolling value="${fmtPrice(price)}" />{:else}<span class="text-muted-foreground">–</span>{/if}
				<Change value={change} class="text-xs leading-4" />
			</div>
		{/if}
	</div>
</div>
