<script lang="ts">
	import type { Snippet } from 'svelte'
	import { fmtRaw, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { network } from '../network.svelte'
	import type { TokenTotal } from './Summary.svelte'

	// The send in one slim line that stays in view under the page's bar while the table scrolls: how many recipients, what
	// it adds up to (and in USD), the transactions and their fee, and the page's action at its right (Send, or what the send is doing).
	// While sending, the line fills with the share that's been paid.
	// Props: recipients (addresses), tokens (a total per token), transactions, fee? (INJ base units), loading (the plan,
	// with its fee, is being made), share? (0–1, once a send has started), action (snippet).
	interface Props {
		recipients: number
		tokens: TokenTotal[]
		transactions: number
		fee?: bigint
		loading: boolean
		share?: number
		action: Snippet
	}
	let { recipients, tokens, transactions, fee, loading, share, action }: Props = $props()

	// The first two tokens in full, then how many more there are.
	const SHOWN = 2
	const exact = $derived(tokens.map((t) => `${toHuman(t.total, network.tokenOf(t.denom).decimals)} ${network.tokenOf(t.denom).symbol}`).join('\n'))
	const usd = $derived(tokens.reduce<number | undefined>((sum, t) => (t.usd === undefined ? sum : (sum ?? 0) + t.usd), undefined))
	const feeUsd = $derived(fee === undefined ? undefined : network.usdValue(INJ_DENOM, fee))
	const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
</script>

<!-- The page's bar is 44px (top-11); this one sits on the page, over the table as it scrolls by. -->
<div class="surface sticky top-11 z-10 flex h-10 items-center gap-4 overflow-hidden pr-1.5 pl-3">
	{#if share !== undefined}
		<span class="bg-foreground/[0.06] pointer-events-none absolute inset-0 origin-left transition-transform duration-300 ease-out" style="transform: scaleX({share})" aria-hidden="true"></span>
	{/if}
	<span class="relative shrink-0 font-medium tabular-nums">{plural(recipients, 'recipient')}</span>
	{#if tokens.length}
		<span class="relative min-w-0 truncate tabular-nums" title={exact}>
			{#each tokens.slice(0, SHOWN) as t, i (t.denom)}
				{@const token = network.tokenOf(t.denom)}
				{i ? ' + ' : ''}{fmtRaw(t.total, token.decimals, 6)} <span class="text-muted-foreground">{token.symbol}</span>
			{/each}
			{#if tokens.length > SHOWN}<span class="text-muted-foreground">{' + '}{tokens.length - SHOWN} more</span>{/if}
		</span>
		{#if usd !== undefined}<span class="text-muted-foreground relative -ml-2 shrink-0 text-xs tabular-nums">{fmtUsd(usd)}</span>{/if}
	{/if}
	<span class="text-muted-foreground relative min-w-0 truncate text-xs tabular-nums max-sm:hidden">
		{plural(transactions, 'transaction')}{#if fee !== undefined}, fee <span title="{toHuman(fee, INJ_DECIMALS)} INJ{feeUsd === undefined ? '' : `, ${fmtUsd(feeUsd)}`}">{fmtSmall(toHuman(fee, INJ_DECIMALS))} INJ</span>{:else if loading}, fee <span class="skeleton inline-block h-3 w-12 rounded align-middle"></span>{/if}
	</span>
	<div class="relative ml-auto flex shrink-0 items-center gap-1.5">{@render action()}</div>
</div>
