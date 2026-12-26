<script lang="ts">
  import CheckIcon from '$lib/icons/check-line.svelte'
  import { copyText } from '$lib/clipboard'
  import CopyIcon from '$lib/icons/file-copy-line.svelte'
  import LogOutIcon from '$lib/icons/logout-box-r-line.svelte'
  import { short } from '$lib/bridge/evm'
  import { chainById } from '$lib/bridge/app.svelte'
  import { cosmosWallet, disconnectCosmos } from '$lib/bridge/cosmos-wallet.svelte'
  import { disconnectSolana, solanaWallet } from '$lib/bridge/solana-wallet.svelte'
  import { disconnect, wallet } from '$lib/bridge/wallet.svelte'

  // A wallet connected only for the bridge's flows (EVM beside the app's Keplr or Leap, Solana, Cosmos), in the page's
  // header: its address, with a menu to copy it or disconnect. A Cosmos wallet shows its address on the chain it was last
  // connected for.
  let { kind = 'evm' }: { kind?: 'evm' | 'solana' | 'cosmos' } = $props()
  const connected = $derived(kind === 'solana' ? solanaWallet : kind === 'cosmos' ? cosmosWallet : wallet)
  const network = $derived(kind === 'solana' ? 'Solana' : kind === 'cosmos' ? (chainById(cosmosWallet.chain)?.name ?? 'Cosmos') : 'EVM')
  // Disconnecting drops every account connected (Consolidate can have several).
  const all = $derived((kind === 'solana' ? solanaWallet.accounts : kind === 'evm' ? wallet.accounts : []).length > 1)

  let open = $state(false)
  let copied = $state(false)
  let root = $state<HTMLElement>()

  async function copy() {
    await copyText(connected.address!).catch(() => {})
    copied = true
    setTimeout(() => {
      copied = open = false
    }, 900)
  }

  const item = 'hover:bg-muted flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none focus-visible:bg-muted'
</script>

<svelte:window onpointerdown={(event) => open && !root?.contains(event.target as Node) && (open = false)} onkeydown={(event) => event.key === 'Escape' && (open = false)} />

{#if connected.address}
  <div class="relative" bind:this={root}>
    <button
      class="hover:bg-foreground/[0.05] focus-visible:ring-ring flex h-7 items-center gap-1.5 rounded-md px-2 text-xs outline-none transition-colors focus-visible:ring-2"
      aria-haspopup="menu"
      aria-expanded={open}
      title="{connected.connected?.name ?? 'Wallet'} on {network}"
      onclick={() => (open = !open)}
    >
      {#if connected.connected?.icon}<img src={connected.connected.icon} alt="" class="size-4 shrink-0 rounded-sm" />{/if}
      <span class="text-muted-foreground">{network}</span>
      <span class="font-mono">{short(connected.address)}</span>
    </button>

    {#if open}
      <div role="menu" class="overlay appear absolute top-full right-0 z-30 mt-1.5 w-48 p-1">
        <button role="menuitem" class={item} onclick={copy}>
          {#if copied}<CheckIcon class="size-3.5" /> Copied{:else}<CopyIcon class="size-3.5" /> Copy address{/if}
        </button>
        <button
          role="menuitem"
          class={item}
          onclick={() => {
            open = false
            if (kind === 'solana') disconnectSolana()
            else if (kind === 'cosmos') disconnectCosmos()
            else disconnect()
          }}
        >
          <LogOutIcon class="size-3.5" /> {all ? 'Disconnect all accounts' : 'Disconnect'}
        </button>
      </div>
    {/if}
  </div>
{/if}
