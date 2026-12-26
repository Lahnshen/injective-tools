<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { copyText } from '$lib/clipboard'
	import { short, toHuman } from '$lib/format'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'
	import type { Token } from '$lib/tokens/types'
	import { grouped, partsOf } from '../token'

	// A token as wallets and this app show it, on a tile: its logo, symbol and name, its supply, whether more can be made,
	// and its denom to copy. What isn't there yet (while it's being typed) shows muted, so the shape stays.
	// Props: denom ('' while it can't be known), symbol, name, logo, supply (base units; undefined: not typed yet), decimals,
	// fixed (nobody can make more).
	interface Props {
		denom: string
		symbol: string
		name: string
		logo: string
		supply: bigint | undefined
		decimals: number
		fixed: boolean
	}
	let { denom, symbol, name, logo, supply, decimals, fixed }: Props = $props()

	// TokenIcon draws a Token: this one isn't in any list yet.
	const token = $derived<Token>({ denom, symbol, name, decimals, logo: logo || undefined, kind: 'factory', verified: false, sources: [] })
	// Every digit: a supply is read in full ("1,000,000,000"), not as "1B".
	const amount = $derived(supply === undefined ? undefined : grouped(toHuman(supply, decimals)))
	// The creator shortened, the subdenom whole: it's the part that tells tokens apart.
	const parts = $derived(partsOf(denom))
	const shownDenom = $derived(parts ? `factory/${short(parts.creator, 8, 4)}/${parts.subdenom}` : denom)

	let copied = $state(false)
	let timer: ReturnType<typeof setTimeout> | undefined
	async function copy() {
		try {
			await copyText(denom)
			copied = true
			clearTimeout(timer)
			timer = setTimeout(() => (copied = false), 1500)
		} catch {
			// Refused (no focus, permissions): the denom stays selectable.
		}
	}
	$effect(() => () => clearTimeout(timer))
</script>

<div class="tile flex flex-col gap-3 p-3">
	<div class="flex min-w-0 items-center gap-2.5">
		<TokenIcon {token} class="size-10" />
		<div class="min-w-0 flex-1">
			<p class={['truncate text-[17px] leading-6 font-medium', !symbol && 'text-muted-foreground']}>{symbol || 'SYMBOL'}</p>
			<p class="text-muted-foreground truncate text-xs leading-4">{name || 'Token name'}</p>
		</div>
		<Badge tone={fixed ? 'neutral' : 'warning'} title={fixed ? 'Nobody can make more' : 'Whoever controls it can make more'}>{fixed ? 'Fixed supply' : 'Mintable'}</Badge>
	</div>
	<div>
		<p class="text-muted-foreground text-xs leading-4">Supply</p>
		<p class="truncate text-[17px] leading-6 tabular-nums" title={amount}>
			{#if amount === undefined}<span class="text-muted-foreground">–</span>{:else}{amount} <span class="text-muted-foreground text-xs leading-none">{symbol}</span>{/if}
		</p>
	</div>
	<div class="-mx-3 -mb-1 flex min-w-0 items-center gap-1 border-t px-3 pt-2">
		<span class={['min-w-0 flex-1 truncate font-mono text-xs leading-5', !denom && 'text-muted-foreground']} title={denom || undefined}>{shownDenom || 'factory/…'}</span>
		{#if denom}
			<button
				type="button"
				class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-5 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:ring-2"
				aria-label={copied ? 'Copied' : 'Copy denom'}
				title={copied ? 'Copied' : 'Copy denom'}
				onclick={copy}
			>
				{#if copied}<CheckIcon class="size-3.5" aria-hidden="true" />{:else}<CopyIcon class="size-3.5" aria-hidden="true" />{/if}
			</button>
		{/if}
	</div>
</div>
