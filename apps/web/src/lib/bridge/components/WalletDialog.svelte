<script lang="ts">
  import Modal from '$lib/components/Modal.svelte'
  import { Spinner } from '$lib/components/ui/spinner'
  import { connectCosmos, cosmosWallet } from '$lib/bridge/cosmos-wallet.svelte'
  import { connectSolana, solanaWallet } from '$lib/bridge/solana-wallet.svelte'
  import { connect, wallet, walletError } from '$lib/bridge/wallet.svelte'

  let connecting = $state('')
  let error = $state('')

  // EVM wallets, or Solana or Cosmos ones when connecting for those chains.
  const KINDS = {
    evm: { title: 'Connect a wallet', install: 'MetaMask or Rabby' },
    solana: { title: 'Connect a Solana wallet', install: 'Phantom or Solflare' },
    cosmos: { title: 'Connect a Cosmos wallet', install: 'Keplr' },
  }
  // The last kind asked for stays while the dialog closes.
  let kind = $state<keyof typeof KINDS>('evm')
  $effect(() => {
    if (!wallet.picking) return
    kind = wallet.picking
    error = ''
  })
  const options = $derived(kind === 'solana' ? solanaWallet.available : kind === 'cosmos' ? cosmosWallet.available : wallet.available)

  async function pick(id: string) {
    connecting = id
    error = ''
    try {
      await (kind === 'solana' ? connectSolana(id) : kind === 'cosmos' ? connectCosmos(id) : connect(id))
    } catch (err) {
      error = walletError(err) ?? ''
    } finally {
      connecting = ''
    }
  }
</script>

<Modal bind:open={() => !!wallet.picking, (open) => !open && (wallet.picking = false)} title={KINDS[kind].title} size="sm" bodyClass="flex flex-col gap-0.5 px-1.5 pb-2">
  {#each options as option (option.id)}
    <button
      class="hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04] flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium outline-none transition-colors disabled:opacity-60"
      disabled={!!connecting}
      onclick={() => pick(option.id)}
    >
      <!-- The wallet's own logo; a wallet without one keeps the row's place. -->
      {#if option.icon}<img src={option.icon} alt="" class="size-6 rounded-md" />{:else}<span class="size-6"></span>{/if}
      <span class="flex-1">{option.name}</span>
      {#if connecting === option.id}<Spinner class="text-muted-foreground size-4" />{/if}
    </button>
  {:else}
    <p class="text-muted-foreground px-2.5 pb-2 text-xs">No wallet found. Install {KINDS[kind].install}, then reload.</p>
  {/each}
  {#if error}<p class="text-destructive px-2.5 pt-1 pb-2 text-xs">{error}</p>{/if}
</Modal>
