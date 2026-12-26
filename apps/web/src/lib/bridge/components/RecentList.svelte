<script lang="ts">
  import { flip } from 'svelte/animate'
  import { fade } from 'svelte/transition'
  import { app, chainFor, navigate } from '$lib/bridge/app.svelte'
  import type { Chain } from '$lib/bridge/api'
  import { ms } from '$lib/bridge/motion'
  import { history, historyKey, loadHistory } from '$lib/bridge/history.svelte'
  import { STATUS_LABEL, STATUS_TONE } from '$lib/bridge/status'
  import { recent, type Recent } from '$lib/bridge/transfers.svelte'
  import { wallet } from '$lib/bridge/wallet.svelte'
  import { fmtAge, fmtExactTime } from '$lib/dates'
  import Badge from '$lib/components/Badge.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import More from '$lib/components/More.svelte'
  import Section from '$lib/components/Section.svelte'
  import ChainIcon from './ChainIcon.svelte'
  import TokenIcon from './TokenIcon.svelte'

  // Transfers sent from this browser, plus everything the server has indexed for the connected wallet. Nothing at all
  // when there are none (unless the wallet's history failed to load).
  let { class: className = '' }: { class?: string } = $props()

  type Row = { key: string; from?: Chain; to?: Chain; fromName: string; toName: string; amount?: string; symbol: string; logo?: string; status: Recent['status']; at: number }
  const side = (id: string | undefined, domain: number | undefined) => {
    const chain = chainFor(id, domain)
    return { chain, name: chain?.name ?? id ?? `Domain ${domain}` }
  }
  const sides = (from: string | undefined, sourceDomain: number | undefined, to: string | undefined, destinationDomain: number | undefined) => {
    const [a, b] = [side(from, sourceDomain), side(to, destinationDomain)]
    return { from: a.chain, to: b.chain, fromName: a.name, toName: b.name }
  }
  const mine = $derived(!!wallet.address && history.owner === wallet.address)
  const rows = $derived.by((): Row[] => {
    const sent = new Set(recent.map((r) => r.txHash))
    const indexed = mine ? history.transfers.filter((t) => !sent.has(t.txHash)) : []
    return [
      ...recent.map((r) => ({ key: r.txHash, ...sides(r.from, r.sourceDomain, r.to, r.destinationDomain), amount: r.amount, symbol: r.route?.fromToken.symbol ?? 'USDC', logo: r.route?.fromToken.logo, status: r.status, at: r.createdAt })),
      // Not timestamped yet means the server only just saw it.
      ...indexed.map((t) => ({ key: historyKey(t), ...sides(undefined, t.sourceDomain, undefined, t.destinationDomain), amount: t.amount, symbol: 'USDC', status: t.status, at: t.time ? t.time * 1000 : Date.now() })),
    ]
      .filter((row, i, all) => all.findIndex((r) => r.key === row.key) === i)
      .sort((a, b) => b.at - a.at)
  })

  // Rows there when the list first showed stay still; one that comes in later (a transfer just sent) is lit for a moment.
  let initial = $state<Set<string>>()
  $effect(() => {
    if (!initial && rows.length) initial = new Set(rows.map((r) => r.key))
  })
  // Ages move on by the minute.
  let now = $state(Date.now())
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 60_000)
    return () => clearInterval(timer)
  })

  // Small amounts (of ETH, say) keep a few significant digits.
  const amount = (value?: string) =>
    !value ? '—' : Number(value).toLocaleString('en-US', Number(value) >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 })
</script>

{#if rows.length || (mine && history.error)}
  <Section title="Recent" class={className}>
    <div class="empty:hidden">
    {#each rows as row (row.key)}
      {@const tone = STATUS_TONE[row.status]}
      <button
        animate:flip={{ duration: ms(200) }}
        in:fade={{ duration: ms(160) }}
        class={[
          'flex h-11 w-full items-center gap-3 border-b px-3 text-left transition-colors last:border-b-0',
          app.view === 'bridge' && app.open === row.key ? 'bg-foreground/[0.06]' : 'hover:bg-foreground/[0.04]',
          initial && !initial.has(row.key) && 'arrive',
        ]}
        onclick={() => navigate('bridge', row.key)}
      >
        <TokenIcon token={{ symbol: row.symbol, logo: row.logo }} class="size-6" />
        <span class="min-w-0 flex-1">
          <span class="block truncate leading-4 font-medium tabular-nums">{amount(row.amount)} {row.symbol}</span>
          <span class="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-1 text-xs leading-4">
            <ChainIcon chain={row.from ?? { id: '', name: row.fromName }} class="size-3.5" />
            <span class="truncate">{row.fromName}</span>
            <span aria-label="to">→</span>
            <ChainIcon chain={row.to ?? { id: '', name: row.toName }} class="size-3.5" />
            <span class="truncate">{row.toName}</span>
          </span>
        </span>
        {#if tone}<Badge {tone}>{STATUS_LABEL[row.status]}</Badge>{/if}
        <span class="text-muted-foreground w-8 shrink-0 text-right text-xs tabular-nums" title={fmtExactTime(row.at)}>{fmtAge(row.at, now)}</span>
      </button>
    {/each}
    </div>

    {#if mine && history.error}
      <LoadError class={rows.length ? 'border-t' : ''} what="your transfers" error={history.error} onretry={() => loadHistory(wallet.address!, rows.length > recent.length)} />
    {:else if mine && (history.loading || history.next !== null)}
      <More loading={history.loading} onclick={() => loadHistory(wallet.address!, true)} />
    {/if}
  </Section>
{/if}
