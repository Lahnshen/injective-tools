<script lang="ts">
	import WalletIcon from '$lib/icons/wallet-3-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import Donut from '$lib/components/charts/Donut.svelte'
	import { seriesColor } from '$lib/components/charts/colors'
	import { fmtShare, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { tokenOf, usdValue } from '$lib/tokens/tokens.svelte'

	// What an account holds, by worth: a ring of its five biggest tokens and "Other", beside them as a list (logo, symbol,
	// amount, worth, share). Tokens without a price aren't counted. Props: balances (undefined while they load), error?,
	// onretry.
	let { balances, error = '', onretry }: { balances: { denom: string; amount: string }[] | undefined; error?: string; onretry: () => void } = $props()

	const TOP = 5
	const priced = $derived(
		(balances ?? [])
			.map((b) => ({ ...b, token: tokenOf(b.denom), usd: usdValue(b.denom, b.amount) ?? 0 }))
			.filter((b) => b.usd >= 0.01)
			.sort((a, b) => b.usd - a.usd),
	)
	const total = $derived(priced.reduce((sum, b) => sum + b.usd, 0))
	const top = $derived(priced.slice(0, TOP))
	const other = $derived(priced.slice(TOP).reduce((sum, b) => sum + b.usd, 0))
	// "Other" in the grey after the seven colours, here and in the ring.
	const parts = $derived([
		...top.map((b, i) => ({ id: b.denom, label: b.token.symbol, value: b.usd, color: seriesColor(i) })),
		...(other > 0 ? [{ id: 'other', label: 'Other', value: other, color: seriesColor(7) }] : []),
	])
	let active = $state<string>()
</script>

<Section title="Holds" class="flex flex-col">
	{#if error && !balances}
		<LoadError what="what it holds" {error} {onretry} />
	{:else if !balances}
		<div class="flex items-center gap-5 p-3" aria-hidden="true">
			<span class="skeleton size-[128px] shrink-0 rounded-full"></span>
			<div class="flex flex-1 flex-col gap-3">{#each { length: 5 }, i (i)}<span class="skeleton h-3.5 w-full"></span>{/each}</div>
		</div>
	{:else if !priced.length}
		<EmptyState title="Nothing of worth" icon={WalletIcon} />
	{:else}
		<div class="@container flex flex-1 flex-col justify-center">
			<div class="flex items-center gap-5 p-3 @max-[26rem]:flex-col @max-[26rem]:gap-3 @max-[26rem]:pb-1.5">
				<Donut {parts} label="What it holds, by worth" size={128} width={12} bind:active />
				<ul class="flex w-full min-w-0 flex-1 flex-col">
					{#each parts as p (p.id)}
						{@const b = top.find((t) => t.denom === p.id)}
						<li class={['flex h-7 items-center gap-2 transition-opacity duration-100', active && active !== p.id && 'opacity-40']} onpointerenter={() => (active = p.id)} onpointerleave={() => (active = undefined)}>
							<span class="size-2 shrink-0" style:background={p.color}></span>
							{#if b}<TokenIcon token={b.token} size="sm" />{/if}
							<span class="min-w-0 flex-1 truncate">{p.label}</span>
							{#if b}<span class="text-muted-foreground shrink-0 text-xs tabular-nums max-sm:hidden" title="{toHuman(b.amount, b.token.decimals)} {b.token.symbol}">{fmtSmall(toHuman(b.amount, b.token.decimals))}</span>{/if}
							<span class="w-20 shrink-0 text-right tabular-nums">{fmtUsd(p.value)}</span>
							<span class="text-muted-foreground w-12 shrink-0 text-right text-xs tabular-nums">{fmtShare(p.value / total)}</span>
						</li>
					{/each}
				</ul>
			</div>
		</div>
	{/if}
</Section>
