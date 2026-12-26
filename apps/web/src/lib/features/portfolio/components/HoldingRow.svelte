<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtUsd } from '$lib/format'
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import type { Holding } from '$lib/portfolio/types'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { rowAmount } from './amount'

	// One holding of a position, on one 36px line: its picture, what it is, one muted fact (what the provider says about it,
	// else its amount), and its value; in a narrow column the fact goes under what it is. It opens its page in the app when
	// it has one and the account is the connected one. A debt's value is negative, in the losses' colour.
	// Props: holding, own (the connected account's), secondary? (the muted fact instead).
	interface Props {
		holding: Holding
		own: boolean
		secondary?: string
	}
	let { holding: h, own, secondary }: Props = $props()

	let broken = $state(false)
	const href = $derived(own ? h.href : undefined)
	const amount = $derived.by(() => {
		if (!h.denom || !h.amount) return undefined
		const t = tokenOf(h.denom)
		const { text, exact } = rowAmount(h.amount, t.decimals)
		return { text: `${text} ${t.symbol}`, exact: `${exact} ${t.symbol}` }
	})
	const fact = $derived(secondary ?? h.detail ?? amount?.text ?? h.sublabel)
	const debt = $derived(h.usd !== undefined && h.usd < 0)
	const tones = { long: 'text-long', short: 'text-short', warning: 'text-warning' }
</script>

<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	class={[
		'text-foreground flex min-h-9 min-w-0 items-center gap-2.5 border-b px-3 no-underline outline-none last:border-b-0',
		href && 'hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04] transition-colors duration-100',
	]}
>
	{#if h.image && !broken}
		<img src={h.image} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="bg-muted size-5 shrink-0 rounded-sm object-cover" onerror={() => (broken = true)} />
	{:else if h.token || (h.denom && h.image === undefined)}
		<TokenIcon token={h.token ?? h.denom!} />
	{:else}
		<span class="bg-muted text-muted-foreground flex size-5 shrink-0 items-center justify-center rounded-full" aria-hidden="true"><CoinsIcon class="size-3" /></span>
	{/if}
	<span class="@container min-w-0 flex-1">
		<span class="flex items-center gap-x-2.5 @max-[13rem]:flex-col @max-[13rem]:items-stretch @max-[13rem]:py-1.5 @max-[13rem]:leading-4">
			<span class="flex min-w-0 items-center gap-2.5">
				<span class="min-w-0 truncate font-medium" title={h.sublabel ? `${h.label}, ${h.sublabel}` : h.label}>{h.label}</span>
				{#if h.badge}<Badge tone={h.badge.tone}>{h.badge.text}</Badge>{/if}
			</span>
			{#if fact}
				<span class={['min-w-0 flex-1 truncate text-xs', h.detail && !secondary && h.tone ? tones[h.tone] : 'text-muted-foreground']} title={amount?.exact ?? fact}>{fact}</span>
			{/if}
		</span>
	</span>
	<span class={['shrink-0 text-right tabular-nums', debt && 'text-short']}>{debt ? `−${fmtUsd(-h.usd!)}` : fmtUsd(h.usd)}</span>
</svelte:element>
