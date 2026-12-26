<script lang="ts">
	// CONTRACT (owned by the wallet executor): the sidebar account button. `compact` is the mobile header variant.
	// Connected: the wallet's icon, the short inj1… address and the wallet's name, the INJ balance small at the right
	// (compact: icon and address only), opening a menu to copy either address, open the account in the app's explorer or
	// the Portfolio, or disconnect.
	import CheckIcon from '$lib/icons/check-line.svelte'
	import { copyText } from '$lib/clipboard'
	import CopyIcon from '$lib/icons/file-copy-line.svelte'
	import EllipsisIcon from '$lib/icons/more-fill.svelte'
	import KeyRoundIcon from '$lib/icons/key-2-line.svelte'
	import LogOutIcon from '$lib/icons/logout-box-r-line.svelte'
	import CompassIcon from '$lib/icons/compass-3-line.svelte'
	import WalletIcon from '$lib/icons/wallet-3-line.svelte'
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
	import { Button } from '$lib/components/ui/button'
	import { accountUrl, INJ_DENOM } from '$lib/injective/config'
	import { fmtAmount, short, toHuman } from '$lib/format'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { cn } from '$lib/utils'
	import { disconnect, openWalletPicker, wallet } from './wallet.svelte'

	let { compact = false }: { compact?: boolean } = $props()

	let open = $state(false)
	let copied = $state<'inj' | 'evm'>()

	// Stays open a moment to show it worked.
	async function copy(event: Event, which: 'inj' | 'evm') {
		event.preventDefault()
		await copyText((which === 'inj' ? wallet.injectiveAddress : wallet.evmAddress) ?? '').catch(() => {})
		copied = which
		setTimeout(() => {
			copied = undefined
			open = false
		}, 900)
	}

	const item = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'
	// INJ has 18 decimals; nothing shows until the balance is known.
	const inj = $derived(knownBalance(INJ_DENOM))
	// There's room for about five characters beside the address: "2.14", "855", "12.3K".
	const injText = $derived.by(() => {
		const human = toHuman(inj ?? 0n, 18)
		const n = Number(human)
		if (n > 0 && n < 0.01) return '<0.01'
		return n < 100 ? fmtAmount(human, 2) : Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3, roundingMode: 'trunc' }).format(n)
	})
</script>

{#snippet avatar(className: string)}
	{#if wallet.icon}
		<img src={wallet.icon} alt="" class={cn('shrink-0 rounded-md', className)} />
	{:else}
		{@const Fallback = wallet.kind === 'dev' ? KeyRoundIcon : WalletIcon}
		<span class={cn('bg-foreground/[0.07] text-muted-foreground flex shrink-0 items-center justify-center rounded-md', className)}><Fallback class="size-4" /></span>
	{/if}
{/snippet}

{#if wallet.injectiveAddress}
	<Menu bind:open>
		<MenuTrigger
			class={[
				'flex items-center justify-start rounded-md border-0 text-left font-normal transition-colors duration-100',
				compact ? 'bg-foreground/[0.06] hover:bg-foreground/[0.1] h-8 w-auto gap-1.5 pr-2.5 pl-1' : 'hover:bg-foreground/[0.05] data-open:bg-foreground/[0.05] h-9 w-full gap-2.5 bg-transparent px-2',
			]}
		>
			{#if compact}
				{@render avatar('size-6 rounded-sm bg-transparent')}
				<span class="font-mono text-xs">{short(wallet.injectiveAddress)}</span>
			{:else}
				{@render avatar('size-6')}
				<span class="min-w-0 flex-1">
					<span class="block truncate font-mono text-xs leading-4">{short(wallet.injectiveAddress)}</span>
					<span class="text-muted-foreground block truncate text-[11px] leading-4">{wallet.name || 'Wallet'}</span>
				</span>
				{#if inj !== undefined}
					<span class="text-muted-foreground shrink-0 text-[11px] tabular-nums" title="{toHuman(inj, 18)} INJ">{injText} INJ</span>
				{:else}
					<EllipsisIcon class="text-muted-foreground size-4 shrink-0" />
				{/if}
			{/if}
		</MenuTrigger>
		<MenuContent
			side={compact ? 'bottom' : 'top'}
			align={compact ? 'end' : 'start'}
			sideOffset={compact ? 6 : 13}
			class={cn('overlay p-1', compact ? 'w-52' : 'w-(--anchor-width)')}
		>
			<MenuItem class={item} closeOnSelect={false} onSelect={(event) => copy(event, 'inj')}>
				{#if copied === 'inj'}<CheckIcon class="size-3.5" /> Copied{:else}<CopyIcon class="size-3.5" /> Copy inj address{/if}
			</MenuItem>
			<MenuItem class={item} closeOnSelect={false} onSelect={(event) => copy(event, 'evm')}>
				{#if copied === 'evm'}<CheckIcon class="size-3.5" /> Copied{:else}<CopyIcon class="size-3.5" /> Copy 0x address{/if}
			</MenuItem>
			<MenuItem class={item}>
				{#snippet render({ props })}
					<a {...props} href={accountUrl(wallet.injectiveAddress ?? '')} class={cn(props.class as string, 'text-foreground no-underline')}>
						<CompassIcon class="size-3.5" /> View in explorer
					</a>
				{/snippet}
			</MenuItem>
			<MenuItem class={item}>
				{#snippet render({ props })}
					<a {...props} href="/" class={cn(props.class as string, 'text-foreground no-underline')}>
						<WalletIcon class="size-3.5" /> Portfolio
					</a>
				{/snippet}
			</MenuItem>
			<MenuItem class={item} onSelect={disconnect}>
				<LogOutIcon class="size-3.5" /> Disconnect
			</MenuItem>
		</MenuContent>
	</Menu>
{:else}
	<Button size={compact ? 'sm' : 'default'} variant="outline" class={[!compact && 'w-full']} onclick={openWalletPicker} disabled={wallet.connecting}>Connect wallet</Button>
{/if}
