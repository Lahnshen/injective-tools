<script lang="ts">
	// The dialog listing wallets, opened by openWalletPicker(), in two groups that each say in a line what they're for:
	// EVM wallets (announced with EIP-6963) and Cosmos wallets (Keplr and Leap), then the dev key in `vite dev`. A wallet is a
	// 44px row across the dialog: its logo, its name, "Installed"; the well-known ones that aren't installed follow, muted,
	// with a link to get them.
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import KeyRoundIcon from '$lib/icons/key-2-line.svelte'
	import WalletIcon from '$lib/icons/wallet-3-line.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import { Spinner } from '$lib/components/ui/spinner'
	import { wallet as evmWallet } from '$lib/bridge/wallet.svelte'
	import { COSMOS_WALLETS, cosmosProvider, type CosmosKind } from './cosmos'
	import { connect, devKeyEnabled, wallet, walletMessage, type WalletKind } from './wallet.svelte'

	const COSMOS: CosmosKind[] = ['keplr', 'leap']
	// EVM wallets offered when the browser has none of them (they announce themselves when installed).
	const EVM_SUGGESTED = [
		{ name: 'MetaMask', install: 'https://metamask.io/download/' },
		{ name: 'Rabby', install: 'https://rabby.io/' },
	]

	let pending = $state('') // the option being connected
	let error = $state('')
	let installed = $state<Record<CosmosKind, boolean>>({ keplr: false, leap: false })
	// A phone or tablet: browsers there take no wallet extensions, only a wallet app's own browser has one.
	let touch = $state(false)

	// Extensions inject their providers as the page loads, some late: looked for each time the dialog opens.
	$effect(() => {
		if (!wallet.picking) return
		error = ''
		installed = { keplr: !!cosmosProvider('keplr'), leap: !!cosmosProvider('leap') }
		touch = matchMedia('(pointer: coarse)').matches
	})

	async function pick(key: string, kind: WalletKind, id?: string) {
		pending = key
		error = ''
		try {
			await connect(kind, id)
		} catch (err) {
			error = walletMessage(err) ?? ''
		} finally {
			pending = ''
		}
	}

	// Keplr and Leap also announce themselves as EVM wallets: their icon comes from there.
	const iconOf = (kind: CosmosKind) => evmWallet.available.find((w) => w.name.toLowerCase().includes(kind))?.icon
	const missingEvm = $derived(touch ? [] : EVM_SUGGESTED.filter((s) => !evmWallet.available.some((w) => w.name.toLowerCase().includes(s.name.toLowerCase()))))

	const row = 'flex h-11 w-full shrink-0 items-center gap-3 px-4 text-left text-[13px] font-medium outline-none transition-colors'
	const pickable = `${row} hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04] disabled:opacity-60`
	const note = 'text-muted-foreground shrink-0 text-xs font-normal'
</script>

{#snippet avatar(icon: string | undefined, fallback: typeof WalletIcon)}
	{#if icon}
		<img src={icon} alt="" class="size-7 shrink-0 rounded-md" />
	{:else}
		{@const Fallback = fallback}
		<span class="bg-foreground/[0.05] text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-md"><Fallback class="size-4" /></span>
	{/if}
{/snippet}

{#snippet group(title: string, about: string)}
	<div class="border-t px-4 pt-2.5 pb-1 first:border-t-0 first:pt-0">
		<p class="text-xs leading-4 font-medium">{title}</p>
		<p class="text-muted-foreground text-xs leading-4">{about}</p>
	</div>
{/snippet}

{#snippet notInstalled(name: string, install: string)}
	<div class={row}>
		<span class="flex min-w-0 flex-1 items-center gap-3 opacity-50">
			{@render avatar(undefined, WalletIcon)}
			<span class="truncate">{name}</span>
		</span>
		<a
			href={install}
			target="_blank"
			rel="noopener noreferrer"
			aria-label="Get {name} (opens in a new tab)"
			class="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex items-center gap-0.5 rounded-sm text-xs font-normal no-underline outline-none focus-visible:ring-2"
		>
			Get it<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
		</a>
	</div>
{/snippet}

<Modal bind:open={wallet.picking} title="Connect a wallet" size="sm" bodyClass="flex flex-col pb-2">
	{@render group('EVM wallets', 'Everything here, EVM tokens and apps included')}
	{#each evmWallet.available as option, i (option.id)}
		<button class={pickable} data-autofocus={i ? undefined : ''} disabled={!!pending} onclick={() => pick(`evm:${option.id}`, 'evm', option.id)}>
			{@render avatar(option.icon, WalletIcon)}
			<span class="flex-1 truncate">{option.name}</span>
			{#if pending === `evm:${option.id}`}<Spinner class="text-muted-foreground size-4" />{:else}<span class={note}>Installed</span>{/if}
		</button>
	{/each}
	{#if touch && !evmWallet.available.length}
		<p class="text-muted-foreground px-4 py-3 text-xs leading-4">On a phone, open this site in your wallet app’s browser.</p>
	{/if}
	{#each missingEvm as suggested (suggested.name)}{@render notInstalled(suggested.name, suggested.install)}{/each}

	{@render group('Cosmos wallets', 'Stake, trade and send, but no EVM transactions')}
	{#each COSMOS.filter((kind) => installed[kind]) as kind (kind)}
		<button class={pickable} disabled={!!pending} onclick={() => pick(kind, kind)}>
			{@render avatar(iconOf(kind), WalletIcon)}
			<span class="flex-1 truncate">{COSMOS_WALLETS[kind].name}</span>
			{#if pending === kind}<Spinner class="text-muted-foreground size-4" />{:else}<span class={note}>Installed</span>{/if}
		</button>
	{/each}
	{#each COSMOS.filter((kind) => !installed[kind]) as kind (kind)}{@render notInstalled(COSMOS_WALLETS[kind].name, COSMOS_WALLETS[kind].install)}{/each}

	{#if import.meta.env.DEV && devKeyEnabled}
		{@render group('Development', 'A key from .env, in vite dev only')}
		<button class={pickable} disabled={!!pending} onclick={() => pick('dev', 'dev')}>
			{@render avatar(undefined, KeyRoundIcon)}
			<span class="flex-1 truncate">Dev key</span>
			{#if pending === 'dev'}<Spinner class="text-muted-foreground size-4" />{/if}
		</button>
	{/if}

	{#if error}
		<p class="text-destructive px-4 pt-2 text-xs leading-4">{error}</p>
	{/if}
</Modal>
