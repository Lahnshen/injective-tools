<script lang="ts">
  import { afterNavigate } from '$app/navigation'
  import LoadError from '$lib/components/LoadError.svelte'
  import PageHeader from '$lib/components/PageHeader.svelte'
  import Section from '$lib/components/Section.svelte'
  import { wallet as hubWallet } from '$lib/wallet/wallet.svelte'
  import { app, loadConfig, navigate, setBridgeQuery } from '$lib/bridge/app.svelte'
  import { cosmosWallet } from '$lib/bridge/cosmos-wallet.svelte'
  import { loadHistory } from '$lib/bridge/history.svelte'
  import { solanaWallet } from '$lib/bridge/solana-wallet.svelte'
  import { wallet } from '$lib/bridge/wallet.svelte'
  import Account from './Account.svelte'
  import Bridge from './Bridge.svelte'
  import Onboard from './Onboard.svelte'
  import RecentList from './RecentList.svelte'
  import Swap from './Swap.svelte'
  import Track from './Track.svelte'
  import WalletDialog from './WalletDialog.svelte'

  // Lahn Bridge inside the app: the Bridge pages (/bridge, /bridge/track, /bridge/get-inj) and Consolidate. Every view
  // stays mounted while its page is open, hidden unless it's the one on screen (app.view, from the URL), so a half-filled
  // form or a lookup survives switching tabs, as on bridge.lahn.dev.

  const SOURCE_URL = 'https://github.com/Lahnshen/bridge'

  void loadConfig()

  // Get INJ is there only when it's offered (offers.ts) and the server swaps.
  $effect(() => {
    if (app.view === 'swap' && app.config && !app.config.swap) navigate('bridge', undefined, true)
  })

  // The wallet's indexed transfers fill the Recent list, refreshed when the wallet changes or the tab comes back.
  $effect(() => {
    if (wallet.address) void loadHistory(wallet.address)
  })
  const refreshHistory = () => document.visibilityState === 'visible' && wallet.address && loadHistory(wallet.address)

  afterNavigate(({ type, from }) => {
    // A link (the sidebar) or back and forward shows the form rather than a transfer opened from the list.
    if (type === 'link' || type === 'popstate') app.open = undefined
    // A form that was already on screen stays as it was, which can be a newer route than the one in the entry: the
    // address bar follows the form. (A new one reads its route from the address bar.)
    if (from?.route.id?.startsWith('/bridge') && app.view === 'bridge') setBridgeQuery(app.bridgeQuery)
  })

  // The app's sidebar shows its own account; wallets connected only for the bridge's flows show here.
  const otherEvm = $derived(!!wallet.address && hubWallet.kind !== 'evm')
  const anyAccount = $derived(otherEvm || !!solanaWallet.address || !!cosmosWallet.address)
</script>

<svelte:document onvisibilitychange={refreshHistory} />

{#snippet headerActions()}
  {#if otherEvm}<Account />{/if}
  {#if solanaWallet.address}<Account kind="solana" />{/if}
  {#if cosmosWallet.address}<Account kind="cosmos" />{/if}
{/snippet}

<!-- Consolidate's table reads in a wider column. -->
<div class={['mx-auto w-full flex-1', app.view === 'onboard' ? 'max-w-2xl' : 'max-w-[27rem]']}>
  <PageHeader title={app.view === 'onboard' ? 'Consolidate' : 'Bridge'} actions={anyAccount ? headerActions : undefined} />

  {#if app.config}
    <div class={{ hidden: app.view !== 'bridge' }}>
      <Bridge />
      <RecentList class="mt-3" />
    </div>
    <div class={{ hidden: app.view !== 'onboard' }}><Onboard /></div>
    {#if app.config.swap}<div class={{ hidden: app.view !== 'swap' }}><Swap /></div>{/if}
    <div class={{ hidden: app.view !== 'track' }}><Track /></div>
  {:else if app.error}
    <Section><LoadError what="the bridge" error={app.error} onretry={loadConfig} /></Section>
  {:else}
    <!-- The form's two boxes and its button, while the server's config loads. -->
    <div class="surface flex flex-col gap-1 p-1" aria-hidden="true">
      <div class="h-8"></div>
      <div class="skeleton h-[6.5rem] rounded-md"></div>
      <div class="skeleton h-[6.5rem] rounded-md"></div>
      <div class="skeleton h-9 rounded-md"></div>
    </div>
  {/if}
</div>
<footer class="text-muted-foreground mx-auto mt-10 flex w-full justify-center text-[11px]">
  <a class="hover:text-foreground underline-offset-2 transition-colors hover:underline" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">Source code</a>
</footer>

<WalletDialog />
