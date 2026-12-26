<script lang="ts">
  import Steps, { type StepState } from '$lib/components/Steps.svelte'
  import { Button } from '$lib/components/ui/button'
  import { INJECTIVE } from '$lib/bridge/api'
  import { app, chainFor, navigate, txLink } from '$lib/bridge/app.svelte'
  import { formatToken, parseAmount } from '$lib/bridge/evm'
  import type { Recent, Route } from '$lib/bridge/transfers.svelte'
  import Journey from './Journey.svelte'
  import TxLink from './TxLink.svelte'
  import { usualOf } from './usual'

  // A transfer sent through another bridge than CCTP. That bridge reports its progress (see transfers.svelte.ts).
  let { item }: { item: Recent & { route: Route } } = $props()

  const route = $derived(item.route)
  const source = $derived(chainFor(item.from, item.sourceDomain))
  const destination = $derived(chainFor(item.to, item.destinationDomain))
  const sourceName = $derived(source?.name ?? item.from ?? `Domain ${item.sourceDomain}`)
  const destinationName = $derived(destination?.name ?? item.to ?? `Domain ${item.destinationDomain}`)
  const sourceUrl = $derived(txLink(source, item.txHash))
  const destinationUrl = $derived(txLink(route.refunded ? source : destination, route.destinationTx))
  const amountIn = $derived(formatToken(parseAmount(item.amount, route.fromToken.decimals) ?? 0n, route.fromToken.decimals))
  // What arrived, else what the quote expected (≈: the bridge may deliver less, down to its minimum).
  const amountOut = $derived(`${route.received ? '' : '≈ '}${formatToken(BigInt(route.received ?? route.amountOut), route.toToken.decimals)}`)

  const labels = $derived(['Sent', `Bridged by ${route.name}`, `Received on ${destinationName}`])
  const states = $derived.by((): StepState[] => {
    switch (item.status) {
      case 'confirming': return ['active', 'todo', 'todo']
      case 'redeemed': return ['done', 'done', 'done']
      case 'failed': return route.refunded ? ['done', 'error', 'todo'] : ['error', 'todo', 'todo']
      default: return ['done', 'active', 'todo']
    }
  })
  // Where it is, in words: what went wrong when it failed.
  const now = $derived(
    item.note ??
      {
        confirming: `Waiting for ${sourceName} to confirm the transaction`,
        redeemed: `Arrived on ${destinationName}`,
        failed: route.refunded ? 'It didn’t go through: refunded' : 'The transfer failed',
      }[item.status as string] ??
      `${route.name} is delivering it to ${destinationName}`,
  )
  const flow = $derived(item.status === 'redeemed' ? 'done' : item.status === 'failed' ? 'failed' : 'moving')
</script>

<Journey
  {source}
  {destination}
  {sourceName}
  {destinationName}
  amount="{amountIn} {route.fromToken.symbol} → {amountOut} {route.toToken.symbol}"
  sub="by {route.name}{route.via ? ` via ${route.via}` : ''}"
  {flow}
  {now}
  at={item.createdAt}
  usual={usualOf(item.txHash)}
/>

<div class="border-t py-3">
  <Steps steps={labels.map((label, i) => ({ label, state: states[i]! }))}>
    {#snippet end(step, i)}
      {#if i === 0 && sourceUrl}<TxLink href={sourceUrl} label="{sourceName} transaction" />
      {:else if i === 2 && destinationUrl}<TxLink href={destinationUrl} label={route.refunded ? 'Refund' : `${destinationName} transaction`} text={route.refunded ? 'Refund' : undefined} />
      {:else if step.state === 'active'}In progress{:else if step.state === 'error'}Failed{/if}
    {/snippet}
  </Steps>
</div>

{#if item.status === 'redeemed' && destination?.domain === INJECTIVE && app.config?.swap}
  <div class="px-3 pb-3"><Button variant="outline" class="w-full" onclick={() => navigate('swap')}>Get INJ for gas</Button></div>
{/if}
