<script lang="ts">
  import Notice from '$lib/components/Notice.svelte'
  import Steps, { type StepState } from '$lib/components/Steps.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { INJECTIVE, redeem, SOLANA, type EvmChain, type Transfer } from '$lib/bridge/api'
  import { app, chainFor, navigate, txLink } from '$lib/bridge/app.svelte'
  import { messageTransmitterOf } from '$lib/bridge/cctp'
  import { encode, formatAmount, short } from '$lib/bridge/evm'
  import { safeHttps } from '$lib/bridge/safe-url'
  import { solanaAddress } from '$lib/bridge/solana'
  import type { Recent } from '$lib/bridge/transfers.svelte'
  import { connectWallet, sendTx, switchChain, waitForReceipt, wallet, walletError } from '$lib/bridge/wallet.svelte'
  import Journey from './Journey.svelte'
  import TxLink from './TxLink.svelte'
  import { usualOf } from './usual'

  // A CCTP transfer from a lookup, or one sent from this browser (which the server may not know about yet): where it is,
  // and claiming or redeeming it when that's left to do.
  let { item, onupdate }: { item: Transfer | Recent; onupdate: (transfer: Transfer) => void } = $props()

  const local = $derived('createdAt' in item ? item : undefined)
  const t = $derived(local ? local.transfer : (item as Transfer))
  const source = $derived(chainFor(local?.from, item.sourceDomain))
  const destination = $derived(chainFor(local?.to, item.destinationDomain))
  const sourceName = $derived(t?.sourceChain ?? source?.name ?? `Domain ${item.sourceDomain}`)
  const destinationName = $derived(t?.destinationChain ?? destination?.name ?? `Domain ${item.destinationDomain}`)
  // Links from the server: https only (see safeHttps), else the explorer's.
  const sourceUrl = $derived(safeHttps(t?.txUrl) ?? txLink(source, item.txHash))
  const redeemUrl = $derived(safeHttps(t?.redeemTxUrl))
  // Solana recipients are 32-byte keys (the USDC account), shown the way Solana shows them.
  const recipient = $derived(t?.recipient && item.destinationDomain === SOLANA && /^0x[0-9a-f]{64}$/i.test(t.recipient) ? solanaAddress(t.recipient) : t?.recipient)

  let busy = $state('')
  let error = $state('')
  let handedOver = $state(false)

  const serverMints = $derived(item.destinationDomain === INJECTIVE && !!app.config?.autoRedeem)
  // This app claims on EVM chains only.
  const claimable = $derived(!!t?.message && !!t.attestation && destination?.kind === 'evm' && (item.status === 'ready' || item.status === 'restricted'))
  const action = $derived(
    serverMints && item.status === 'ready'
      ? 'redeem'
      : serverMints && item.status === 'pending' && !local && !handedOver
        ? 'queue' // transfers sent from here are handed over automatically
        : claimable
          ? 'claim'
          : undefined,
  )

  const labels = $derived(['Sent', 'Attested by Circle', `Received on ${destinationName}`])
  const states = $derived.by((): StepState[] => {
    switch (item.status) {
      case 'confirming': return ['active', 'todo', 'todo']
      case 'failed': return ['error', 'todo', 'todo']
      case 'pending': return ['done', 'active', 'todo']
      case 'ready': return ['done', 'done', 'active']
      case 'restricted': return ['done', 'done', claimable ? 'active' : 'error']
      case 'redeemed': return ['done', 'done', 'done']
    }
  })

  // Where it is, in words: the server's note when it has one.
  const now = $derived(
    local?.note ??
      t?.note ??
      {
        confirming: `Waiting for ${sourceName} to confirm the transaction`,
        pending: 'Waiting for Circle to attest it',
        ready: claimable ? `Ready to claim on ${destinationName}` : `Arriving on ${destinationName}`,
        restricted: claimable ? `Ready to claim on ${destinationName}` : 'Circle holds it back',
        redeemed: `Arrived on ${destinationName}`,
        failed: 'The transfer failed',
      }[item.status],
  )
  const flow = $derived(item.status === 'redeemed' ? 'done' : item.status === 'failed' ? 'failed' : claimable ? 'waiting' : item.status === 'restricted' ? 'failed' : 'moving')

  // Our server mints it on Injective, gas free. Before Circle attests, it queues it for later.
  async function serverRedeem() {
    busy = item.status === 'pending' ? 'Queuing…' : 'Redeeming…'
    error = ''
    try {
      const { transfers } = await redeem(item.txHash, item.sourceDomain!)
      handedOver = true
      const updated = transfers.find((x) => x.nonce === t?.nonce) ?? transfers[0]
      if (updated) onupdate(updated)
    } catch (err) {
      error = (err as Error).message
    } finally {
      busy = ''
    }
  }

  // The connected wallet mints it on the destination chain.
  async function claim() {
    if (!wallet.address) return connectWallet()
    const chain = destination as EvmChain
    const { message, attestation } = t!
    error = ''
    try {
      busy = `Switching to ${chain.name}…`
      await switchChain(chain)
      busy = 'Confirm in your wallet…'
      const data = encode.receiveMessage(message!, attestation!)
      const hash = await sendTx(chain, { to: messageTransmitterOf(chain), data }, { padGas: chain.domain === INJECTIVE })
      busy = 'Claiming…'
      if (!(await waitForReceipt(hash, chain))) throw new Error('The claim transaction failed.')
      const redeemTxUrl = txLink(chain, hash)
      onupdate({ ...t!, status: 'redeemed', note: undefined, message: undefined, attestation: undefined, redeemTx: hash, redeemTxUrl })
    } catch (err) {
      error = walletError(err) ?? ''
    } finally {
      busy = ''
    }
  }
</script>

<Journey
  {source}
  {destination}
  {sourceName}
  {destinationName}
  amount="{formatAmount(t?.amount ?? local?.amount)} USDC"
  sub={recipient ? `to ${short(recipient)}` : undefined}
  {flow}
  {now}
  at={t?.time ? t.time * 1000 : local?.createdAt}
  usual={usualOf(item.txHash)}
/>

<div class="border-t py-3">
  <Steps steps={labels.map((label, i) => ({ label, state: states[i]! }))}>
    {#snippet end(step, i)}
      {#if i === 0 && sourceUrl}<TxLink href={sourceUrl} label="{sourceName} transaction" />
      {:else if i === 2 && redeemUrl}<TxLink href={redeemUrl} label="{destinationName} transaction" />
      {:else if step.state === 'active'}In progress{:else if step.state === 'error'}Failed{/if}
    {/snippet}
  </Steps>
</div>

{#if action}
  <div class="px-3 pb-3">
    <Button
      variant={action === 'queue' ? 'outline' : 'default'}
      size={action === 'queue' ? 'default' : 'lg'}
      class="w-full"
      disabled={!!busy}
      title={action === 'queue' ? 'Mint it on Injective as soon as Circle attests it' : undefined}
      onclick={action === 'claim' ? claim : serverRedeem}
    >
      {#if busy}<Spinner class="size-4" />{busy}{:else if action === 'claim'}Claim on {destination?.name}{:else if action === 'queue'}Redeem when attested{:else}Redeem{/if}
    </Button>
  </div>
{:else if item.status === 'redeemed' && item.destinationDomain === INJECTIVE && app.config?.swap}
  <div class="px-3 pb-3"><Button variant="outline" class="w-full" onclick={() => navigate('swap')}>Get INJ for gas</Button></div>
{/if}

{#if error}
  <Notice tone="destructive" class="mx-3 mb-3">{error}</Notice>
{/if}
