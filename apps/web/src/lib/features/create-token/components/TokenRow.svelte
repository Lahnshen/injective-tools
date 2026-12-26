<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { Button, buttonVariants } from '$lib/components/ui/button'
	import { fmtAmount, toHuman } from '$lib/format'
	import EllipsisIcon from '$lib/icons/more-fill.svelte'
	import { accountUrl } from '$lib/injective/config'
	import { resource } from '$lib/resource.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { cn } from '$lib/utils'
	import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@ui-sdk/svelte/menu'
	import { fetchMadeToken, type MadeToken } from '../chain'
	import { controllerOf, grouped, partsOf } from '../token'
	import type { Action } from './ManageModal.svelte'

	// One token this account made, in a 48px row: logo, symbol and name; its supply; who controls it; and, when that's you,
	// Mint and Burn on hover with the rest in a menu.
	// Props: denom, onaction(action, token, reread) (reread: the row reads the token again once it's done).
	let { denom, onaction }: { denom: string; onaction: (action: Action, token: MadeToken, reread: () => void) => void } = $props()

	const made = resource(() => `create-token:made:${denom}`, (signal) => fetchMadeToken(denom, signal))
	const t = $derived(made.value)
	const subdenom = $derived(partsOf(denom)?.subdenom ?? denom)
	const control = $derived(t ? controllerOf(t.admin, wallet.injectiveAddress) : undefined)
	const supply = $derived(t ? toHuman(t.supply, t.decimals) : '')

	// Whole tokens from a thousand up (the cents of a supply that size say nothing); fmtAmount's "1.2B" past a billion.
	function fmtSupply(human: string) {
		const n = Number(human)
		return n >= 1000 && n < 1e9 ? grouped(human.split('.')[0]) : fmtAmount(human, 2)
	}

	const act = (a: Action) => t && onaction(a, t, () => void made.refresh())

	const menu = 'overlay w-44 p-1'
	const item = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'
</script>

{#snippet link(label: string, href: string)}
	<MenuItem class={item}>
		{#snippet render({ props })}
			<a {...props} {href} class={cn(props.class as string, 'text-foreground no-underline')}>{label}</a>
		{/snippet}
	</MenuItem>
{/snippet}

<tr class="group hover:bg-foreground/[0.04] h-12 border-b last:border-b-0">
	<td class="px-3">
		<div class="flex min-w-0 items-center gap-2.5">
			{#if t}
				<TokenIcon token={{ denom, symbol: t.symbol, name: t.name, decimals: t.decimals, logo: t.logo || undefined, kind: 'factory', verified: false, sources: [] }} class="size-6" />
			{:else}
				<span class="skeleton size-6 shrink-0 rounded-full"></span>
			{/if}
			<div class="min-w-0">
				<p class="truncate leading-4 font-medium">{t?.symbol || subdenom}</p>
				<p class="text-muted-foreground truncate text-xs leading-4" title={denom}>{t?.name || subdenom}</p>
			</div>
		</div>
	</td>
	<td class="px-3 text-right tabular-nums">
		{#if t}
			<span class="whitespace-nowrap" title="{grouped(supply)} {t.symbol}">{fmtSupply(supply)} <span class="text-muted-foreground text-xs leading-none">{t.symbol}</span></span>
		{:else if made.error}
			<button type="button" class="text-muted-foreground hover:text-foreground text-xs underline underline-offset-2" title={made.error} onclick={() => made.refresh()}>Retry</button>
		{:else}
			<span class="skeleton inline-block h-3.5 w-20 rounded align-middle"></span>
		{/if}
	</td>
	<td class="px-3 max-sm:hidden">
		{#if control === 'you'}You{:else if control === 'nobody'}<span class="text-muted-foreground">Nobody</span>{:else if t}<Address address={t.admin} explorer head={8} tail={4} class="text-xs" />{:else}<span class="skeleton inline-block h-3.5 w-14 rounded align-middle"></span>{/if}
	</td>
	<td class="pr-3">
		<div class="flex items-center justify-end gap-1">
			{#if control === 'you'}
				<Button variant="row" size="xs" class="max-sm:hidden" aria-label="Mint {t?.symbol}" onclick={() => act('mint')}>Mint</Button>
				<Button variant="row" size="xs" class="max-sm:hidden" aria-label="Burn {t?.symbol}" onclick={() => act('burn')}>Burn</Button>
			{/if}
			<Menu>
				<MenuTrigger aria-label="More for {t?.symbol || subdenom}" class={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'text-muted-foreground hover:text-foreground -mr-1.5')} disabled={!t}>
					<EllipsisIcon class="size-4" aria-hidden="true" />
				</MenuTrigger>
				<MenuContent side="bottom" align="end" sideOffset={4} class={menu}>
					{#if control === 'you'}
						<MenuItem class={cn(item, 'sm:hidden')} onSelect={() => act('mint')}>Mint</MenuItem>
						<MenuItem class={cn(item, 'sm:hidden')} onSelect={() => act('burn')}>Burn</MenuItem>
						<MenuItem class={item} onSelect={() => act('edit')}>Edit details</MenuItem>
						<MenuItem class={item} onSelect={() => act('handover')}>Hand over control</MenuItem>
						<MenuItem class={cn(item, 'text-destructive')} onSelect={() => act('giveup')}>Give up control</MenuItem>
						<MenuSeparator class="my-1 border-t" />
					{/if}
					{@render link('Send to many', '/multisend')}
					{@render link('Creator in explorer', accountUrl(partsOf(denom)?.creator ?? ''))}
				</MenuContent>
			</Menu>
		</div>
	</td>
</tr>
