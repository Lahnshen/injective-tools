<script lang="ts">
  import CheckIcon from '$lib/icons/check-line.svelte'
  import CoinsIcon from '$lib/icons/coins-line.svelte'
  import RefreshIcon from '$lib/icons/refresh-line.svelte'
  import EmptyState from '$lib/components/EmptyState.svelte'
  import Section from '$lib/components/Section.svelte'
  import { chainById } from '$lib/bridge/app.svelte'
  import { walletKind } from '$lib/bridge/address'
  import { formatToken, short } from '$lib/bridge/evm'
  import { NOTES, onboard, scan, scanTargets, several, walletFor, type Row, type Selected } from '$lib/bridge/onboard.svelte'
  import { fmtUsd } from '$lib/format'
  import ChainIcon from './ChainIcon.svelte'
  import TokenIcon from './TokenIcon.svelte'

  // What the scan found on every other network, largest first, to tick: ticking a token takes it whole whatever the amount,
  // unticking leaves it out. Holdings under a dollar, and more than fill a screen, show on demand; ticked ones always do.
  let { list, picked, disabled = false, ontoggle, class: className = '' }: { list: Row[]; picked: Map<string, Selected>; disabled?: boolean; ontoggle: (row: Row) => void; class?: string } =
    $props()

  const FIRST = 12
  let everything = $state(false)

  // Tokens that look unsellable don't count towards the total.
  const worth = (r: Row) => (r.note === 'illiquid' ? 0 : (r.holding.usd ?? 0))
  const sorted = $derived([...list].sort((a, b) => worth(b) - worth(a)))
  const visible = $derived(everything ? sorted : sorted.filter((r, i) => picked.has(r.key) || (i < FIRST && !r.small)))
  const total = $derived(list.reduce((sum, r) => sum + worth(r), 0))
  const hidden = $derived(list.length - visible.length)
  const failed = $derived([...new Map(onboard.holdings.flatMap((g) => Object.values(g)).filter((c) => c.error).map((c) => [c.chain, c])).values()])
  // Whose a holding is, where a wallet has several accounts connected.
  const ownerOf = (r: Row) => {
    const kind = walletKind(r.chain)
    return (kind === 'evm' || kind === 'solana') && several(kind) ? r.owner : ''
  }
  const amount = (r: Row, units: bigint) => formatToken(units, r.holding.token.decimals)
  const nameOf = (id: string) => chainById(id)?.name ?? id

  // The chains being read for the connected accounts, each lit once it has answered.
  const targets = $derived.by(() => {
    const config = onboard.config
    if (!config) return []
    return [...new Set(onboard.groups.flatMap((a) => scanTargets(config, a)))].flatMap((id) => chainById(id) ?? [])
  })
  const answered = $derived(new Set(onboard.holdings.flatMap((h) => Object.keys(h))))
  const STRIP = 12
  const read = $derived(targets.filter((c) => answered.has(c.id)).length)
</script>

<Section title="Found on other chains" class={className}>
  {#snippet actions()}
    {#if onboard.scanning && targets.length}
      <span class="text-muted-foreground flex items-center gap-2 text-xs tabular-nums" role="status">
        <span class="flex items-center gap-0.5 max-sm:hidden" aria-hidden="true">
          <!-- The main networks: there can be seventy. -->
          {#each targets.slice(0, STRIP) as chain (chain.id)}
            <span class={['transition-opacity duration-200', answered.has(chain.id) ? 'opacity-100' : 'opacity-25']} title={chain.name}><ChainIcon {chain} class="size-4" /></span>
          {/each}
        </span>
        <span class="whitespace-nowrap">{read} of {targets.length} chains</span>
      </span>
    {:else if list.length}
      {#key total}<span class="settle text-[13px] font-medium tabular-nums">≈ {fmtUsd(total)}</span>{/key}
    {/if}
    <button
      type="button"
      class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring -mr-1.5 flex size-7 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 disabled:opacity-50"
      aria-label="Read the balances again"
      title="Read the balances again"
      disabled={disabled || !!onboard.scanning}
      onclick={() => scan(true)}
    >
      <RefreshIcon class={['size-4', onboard.scanning && 'animate-spin']} aria-hidden="true" />
    </button>
  {/snippet}

  {#if visible.length}
    <div class="text-muted-foreground bg-band flex h-8 items-center gap-2.5 border-b px-3 text-xs">
      <span class="flex-1">Asset</span>
      <span class="w-20 text-right sm:w-24">Amount</span>
      <span class="w-16 text-right sm:w-20">Value</span>
    </div>
    <div>
    {#each visible as r (r.key)}
      {@const pick = picked.get(r.key)}
      {@const raw = BigInt(r.holding.raw)}
      {@const connect = r.note === 'wallet' && !disabled ? walletFor(r.chain) : undefined}
      {@const owner = ownerOf(r)}
      <!-- A holding that needs another wallet isn't picked: its row offers to connect that wallet instead. -->
      <svelte:element
        this={connect ? 'div' : 'button'}
        type={connect ? undefined : 'button'}
        role={connect ? undefined : 'checkbox'}
        aria-checked={connect ? undefined : !!pick}
        disabled={connect ? undefined : disabled || !!r.note}
        class={['flex w-full items-center gap-2.5 border-b px-3 py-2 text-left outline-none transition-colors last:border-b-0', !connect && !r.note && 'hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]']}
        onclick={connect ? undefined : () => ontoggle(r)}
      >
        <span
          class={[
            // Check's box, drawn here: the whole row is the checkbox.
            'flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors',
            pick ? 'bg-foreground border-foreground text-background' : r.note ? 'border-muted-foreground/30' : 'border-muted-foreground',
          ]}
          aria-hidden="true"
        >
          {#if pick}<CheckIcon class="size-3" />{/if}
        </span>
        <span class="relative shrink-0">
          <TokenIcon token={r.holding.token} class="size-6 text-[10px] {r.note ? 'opacity-60' : ''}" />
          <ChainIcon chain={r.chain} class="ring-card absolute -right-1 -bottom-0.5 size-3 text-[6px] ring-2" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate leading-4 font-medium">{r.holding.token.symbol}</span>
          <span class="text-muted-foreground block truncate text-xs leading-4">
            {r.chain.name}{#if owner}<span class="font-mono" title={owner}>, {short(owner)}</span>{/if}{#if connect}
              <button type="button" class="text-foreground ml-1 hover:underline" onclick={connect.connect}>{connect.label}</button>
            {:else if r.note}, {NOTES[r.note]}{:else if r.noGas}<span class="text-warning" title="No gas on {r.chain.name}: the plan brings some first, or leaves it">, no gas</span>{/if}
          </span>
        </span>
        <!-- What moves of it: all of it, or the part an amount takes (the gas token keeps some for gas); the whole in the title. -->
        <span
          class="text-muted-foreground w-20 shrink-0 truncate text-right text-xs tabular-nums sm:w-24"
          title={pick && pick.amount < raw ? `${amount(r, pick.amount)} of ${amount(r, raw)} ${r.holding.token.symbol}` : `${amount(r, raw)} ${r.holding.token.symbol}`}
        >
          {amount(r, pick?.amount ?? raw)}
        </span>
        <span class={['w-16 shrink-0 text-right tabular-nums sm:w-20', !pick && 'text-muted-foreground']} title={r.holding.source === 'symbol' ? 'Priced by its symbol: a guess' : undefined}>
          {#if r.holding.usd === undefined}<span class="text-xs">No price</span>{:else if pick}{#key pick.usd}<span class="settle inline-block">{fmtUsd(pick.usd)}</span>{/key}{:else}{fmtUsd(r.holding.usd)}{/if}
        </span>
      </svelte:element>
    {/each}
    </div>
  {:else if onboard.scanning || !onboard.scanned}
    <div>
      {#each { length: 4 }, i (i)}
        <div class="flex h-11 items-center gap-2.5 border-b px-3 last:border-b-0" aria-hidden="true">
          <span class="skeleton size-6 rounded-full"></span>
          <span class="skeleton h-3 w-24 rounded"></span>
          <span class="skeleton ml-auto h-3 w-14 rounded"></span>
        </div>
      {/each}
    </div>
  {:else}
    <EmptyState icon={CoinsIcon} title={hidden ? 'Only dust under $1' : 'Nothing found'} />
  {/if}

  {#if hidden || everything || failed.length}
    <!-- Like More, with the networks that didn't answer on the same line. -->
    <div class="text-muted-foreground bg-band flex h-9 items-center gap-3 border-t px-3 text-xs">
      {#if hidden || everything}
        <button type="button" class="hover:text-foreground focus-visible:ring-ring shrink-0 rounded-sm outline-none transition-colors focus-visible:ring-2" onclick={() => (everything = !everything)}>
          {everything ? 'Show less' : `Show all ${list.length}`}
        </button>
      {/if}
      {#if failed.length}
        <span class="ml-auto min-w-0 truncate" title={failed.map((c) => `${nameOf(c.chain)}: ${c.error}`).join('\n')}>
          Couldn’t read {failed.map((c) => nameOf(c.chain)).slice(0, 2).join(', ')}{failed.length > 2 ? ` +${failed.length - 2}` : ''}
        </span>
        <button type="button" class="text-foreground shrink-0 hover:underline" disabled={disabled || !!onboard.scanning} onclick={() => scan(true)}>Retry</button>
      {/if}
    </div>
  {/if}
</Section>
