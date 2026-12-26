<script lang="ts">
  import ArrowLeftIcon from '$lib/icons/arrow-left-line.svelte'
  import ArrowLeftRightIcon from '$lib/icons/arrow-left-right-line.svelte'
  import { untrack } from 'svelte'
  import Badge from '$lib/components/Badge.svelte'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import More from '$lib/components/More.svelte'
  import Notice from '$lib/components/Notice.svelte'
  import SearchField from '$lib/components/SearchField.svelte'
  import Section from '$lib/components/Section.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { getHistory, getTxTransfers, isAddress, isTxHash, type Transfer } from '$lib/bridge/api'
  import { app, chainFor, linkedQuery, replaceUrl } from '$lib/bridge/app.svelte'
  import { formatAmount } from '$lib/bridge/evm'
  import { STATUS_LABEL, STATUS_TONE } from '$lib/bridge/status'
  import { fmtDay } from '$lib/dates'
  import Widget from '$lib/components/Widget.svelte'
  import BridgeTabs from './BridgeTabs.svelte'
  import ChainIcon from './ChainIcon.svelte'
  import RecentList from './RecentList.svelte'
  import TransferCard from './TransferCard.svelte'

  // A tx hash shows its transfers, an address every transfer from or to it (finished ones too), a page at a time.
  let query = $state(linkedQuery())
  let searched = $state('')
  let results = $state<Transfer[]>()
  let next = $state<number | null>(null) // offset of the address's next page
  let loading = $state(false)
  let loadingMore = $state(false)
  let wrong = $state('') // what's wrong with the text itself
  let error = $state('') // why the lookup failed
  let moreError = $state('')
  let latest = 0
  let opened = $state<string>() // key of the result shown on its own

  const key = (t: Transfer) => `${t.sourceDomain}:${t.txHash}:${t.nonce ?? ''}`

  async function search(q = query.trim()) {
    if (!isAddress(q) && !isTxHash(q)) {
      wrong = 'Enter a 0x…, inj1… or Solana address, or a transaction hash.'
      error = ''
      results = undefined
      return
    }
    const id = ++latest
    loading = true
    wrong = error = moreError = ''
    try {
      const page = isTxHash(q) ? { ...(await getTxTransfers(q)), next: null } : await getHistory(q)
      if (id !== latest) return
      results = page.transfers
      next = page.next
      searched = q
      // A transaction's one transfer opens straight away.
      opened = isTxHash(q) && page.transfers.length === 1 ? key(page.transfers[0]!) : undefined
      if (app.view === 'track') replaceUrl(`/bridge/track?q=${encodeURIComponent(q)}`)
    } catch (err) {
      if (id === latest) {
        error = (err as Error).message
        results = undefined
      }
    } finally {
      if (id === latest) loading = false
    }
  }

  async function loadMore() {
    const id = latest
    loadingMore = true
    moreError = ''
    try {
      const page = await getHistory(searched, next!)
      if (id !== latest) return
      const seen = new Set(results!.map(key))
      results = [...results!, ...page.transfers.filter((t) => !seen.has(key(t)))]
      next = page.next
    } catch (err) {
      if (id === latest) moreError = (err as Error).message
    } finally {
      loadingMore = false
    }
  }

  // A link to a lookup runs it, also one followed while this page is open (or back to an earlier one).
  $effect(() => {
    const q = linkedQuery()
    if (q && q !== untrack(() => searched))
      untrack(() => {
        query = q
        void search(q)
      })
  })

  // Keep transfers in flight fresh, while they're on screen.
  $effect(() => {
    if (app.view !== 'track' || !results?.some((t) => t.status === 'pending')) return
    const timer = setInterval(() => !document.hidden && refreshPending(), 30_000)
    return () => clearInterval(timer)
  })

  async function refreshPending() {
    const id = latest
    const txs = new Map(results!.filter((t) => t.status === 'pending' && t.txHash).map((t) => [t.txHash, t.sourceDomain]))
    for (const [hash, domain] of txs) {
      const fresh = await getTxTransfers(hash, domain).catch(() => undefined)
      if (id !== latest) return
      for (const transfer of fresh?.transfers ?? []) merge(transfer)
    }
  }

  const merge = (transfer: Transfer) => (results = results?.map((t) => (key(t) === key(transfer) ? { ...transfer, time: transfer.time ?? t.time } : t)))

  function update(transfer: Transfer) {
    latest++ // a refresh started before this is stale
    merge(transfer)
  }
  const shown = $derived(results?.find((t) => key(t) === opened))
  const nameOf = (domain: number | undefined, name?: string) => name ?? chainFor(undefined, domain)?.name ?? `Domain ${domain}`
  const day = (time?: number) => (time ? fmtDay(time * 1000) : '')
</script>

<Widget>
  {#snippet header()}<BridgeTabs />{/snippet}
  <form
    class="flex gap-1"
    onsubmit={(event) => {
      event.preventDefault()
      void search()
    }}
  >
    <SearchField
      mono
      size="lg"
      class="flex-1"
      placeholder="Address or transaction hash"
      label="Wallet address or transaction hash"
      enterkeyhint="search"
      bind:value={query}
    />
    <Button type="submit" variant="outline" size="lg" disabled={loading}>{#if loading}<Spinner class="size-4" />{/if}Search</Button>
  </form>
</Widget>

{#if wrong}
  <Notice tone="destructive" class="mt-3">{wrong}</Notice>
{:else if error}
  <Section title="Transfers" class="mt-3">
    <LoadError what="the transfers" {error} busy={loading} onretry={() => search()} />
  </Section>
{/if}

{#if shown}
  <button class="text-muted-foreground hover:text-foreground mt-3 mb-2 flex items-center gap-1 text-xs leading-4 transition-colors" onclick={() => (opened = undefined)}>
    <ArrowLeftIcon class="size-3.5" aria-hidden="true" />All results
  </button>
  <Section>
    <TransferCard item={shown} onupdate={update} />
  </Section>
{:else if results}
  <Section title="Transfers" class="mt-3">
    {#each results as transfer (key(transfer))}
      {@const tone = STATUS_TONE[transfer.status]}
      <button
        class="hover:bg-foreground/[0.04] flex w-full items-center gap-2.5 border-b px-3 py-2 text-left transition-colors last-of-type:border-b-0"
        onclick={() => (opened = key(transfer))}
      >
        <span class="flex shrink-0 -space-x-1.5" aria-hidden="true">
          <ChainIcon chain={chainFor(undefined, transfer.sourceDomain) ?? { id: '', name: nameOf(transfer.sourceDomain, transfer.sourceChain) }} class="ring-card size-5 text-[9px] ring-2" />
          <ChainIcon chain={chainFor(undefined, transfer.destinationDomain) ?? { id: '', name: nameOf(transfer.destinationDomain, transfer.destinationChain) }} class="ring-card size-5 text-[9px] ring-2" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate leading-4 font-medium tabular-nums">{formatAmount(transfer.amount)} USDC</span>
          <span class="text-muted-foreground block truncate text-xs leading-4">{nameOf(transfer.sourceDomain, transfer.sourceChain)} → {nameOf(transfer.destinationDomain, transfer.destinationChain)}</span>
        </span>
        {#if tone}<Badge {tone}>{STATUS_LABEL[transfer.status]}</Badge>{/if}
        <span class="text-muted-foreground w-14 shrink-0 text-right text-xs tabular-nums">{day(transfer.time)}</span>
      </button>
    {:else}
      <EmptyState icon={ArrowLeftRightIcon} title="No transfers found" />
    {/each}
    {#if next !== null}
      <More loading={loadingMore} error={moreError} onclick={loadMore} />
    {/if}
  </Section>
{:else if !error && !wrong}
  <RecentList class="mt-3" />
{/if}
