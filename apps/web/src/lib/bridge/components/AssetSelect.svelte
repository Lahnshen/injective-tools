<script lang="ts" module>
  import { getTokens, type Token } from '$lib/bridge/api'

  // Each chain's list loads once per page view.
  const lists = new Map<string, ReturnType<typeof getTokens>>()
  const listOf = (chain: string) => {
    let hit = lists.get(chain)
    if (!hit) {
      hit = getTokens(chain)
      lists.set(chain, hit)
      hit.catch(() => lists.delete(chain))
    }
    return hit
  }
  // Lists can name a token twice (two bridges' entries for it).
  const unique = (tokens: Token[]) => [...new Map(tokens.map((t) => [t.address.toLowerCase(), t])).values()]

  // Typing straight away suits a mouse and keyboard; on a phone the keyboard would cover the list.
  const typing = matchMedia('(pointer: fine)').matches

  // The networks most transfers use, in this order, above the rest (A to Z). Sending to Injective is the usual transfer, so
  // the From side starts with where people bridge from, and Injective comes after them there.
  const USUAL = ['ethereum', 'solana', 'base', 'arbitrum']
  const OTHERS = ['bnb', 'optimism', 'polygon', 'avalanche', 'osmosis', 'cosmoshub', 'noble', 'bitcoin', 'hyperliquid', 'tron', 'sui']
  const INJECTIVE_IDS = ['injective', 'injective-cosmos']
  const POPULAR = { from: [...USUAL, ...INJECTIVE_IDS, ...OTHERS], to: [...INJECTIVE_IDS, ...USUAL, ...OTHERS] }
</script>

<script lang="ts">
  import ArrowLeftIcon from '$lib/icons/arrow-left-line.svelte'
  import CheckIcon from '$lib/icons/check-line.svelte'
  import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
  import SearchIcon from '$lib/icons/search-line.svelte'
  import { tick } from 'svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import Modal from '$lib/components/Modal.svelte'
  import SearchField from '$lib/components/SearchField.svelte'
  import { Spinner } from '$lib/components/ui/spinner'
  import { sameToken, type Chain } from '$lib/bridge/api'
  import { short } from '$lib/bridge/evm'
  import { injective, isInjective } from '$lib/bridge/app.svelte'
  import { connected } from '$lib/bridge/reach'
  import ChainIcon from './ChainIcon.svelte'
  import TokenIcon from './TokenIcon.svelte'

  // One side of the transfer, token and chain in one button. It opens a dialog to pick a network, then one of its tokens:
  // the list (popular ones first), or a search by symbol, name or contract address. The other side's network is marked:
  // picking it swaps the sides. Networks the app can only send to are disabled on the From side; ones with no bridge to
  // the network they'd be bridged with (the other side, or Injective, which is always on one side) say so.
  let {
    chain,
    token,
    chains,
    other,
    side,
    title,
    disabled = false,
    onchange,
  }: {
    chain: Chain
    token: Token
    chains: Chain[]
    other: Chain
    side: 'from' | 'to'
    title: string
    disabled?: boolean
    onchange: (chain: Chain, token: Token) => void
  } = $props()

  let open = $state(false)
  let networks = $state<HTMLElement>()
  let tokenSearch = $state<HTMLInputElement>()
  let browsing = $state<Chain>() // the network whose tokens are listed
  let pane = $state<'chains' | 'tokens'>('tokens') // on phones the dialog shows one list at a time
  let chainQuery = $state('')
  let query = $state('')
  let found = $state<Token[]>([])
  let loading = $state(false)
  let error = $state('')
  let attempt = $state(0) // Retry loads again

  const label = $derived(side === 'from' ? 'From' : 'To')
  const otherLabel = $derived(side === 'from' ? 'To' : 'From')
  // One side is always Injective (see choose in Bridge.svelte): picking another network while the other side isn't
  // Injective puts Injective there, so that's the network a pick would be bridged with.
  const partner = (c: Chain) => (isInjective(c) || isInjective(other) ? other : injective())

  // A search matches the start of words in a network's name or id: "osmo" finds Osmosis, not Cosmos Hub.
  const words = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const listed = $derived.by(() => {
    const q = words(chainQuery)
    const popular = POPULAR[side]
    const matches = chains.filter((c) => {
      const own = [...words(c.name), ...words(c.id)]
      return q.every((part) => own.some((word) => word.startsWith(part)))
    })
    const top = matches.filter((c) => popular.includes(c.id)).sort((a, b) => popular.indexOf(a.id) - popular.indexOf(b.id))
    const rest = matches.filter((c) => !popular.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name))
    return { top, rest }
  })

  $effect(() => {
    void attempt
    if (!open || !browsing) return
    const [id, q] = [browsing.id, query.trim()]
    loading = true
    error = ''
    let stale = false
    const load = () =>
      (q ? getTokens(id, q) : listOf(id)).then(
        (result) => {
          if (stale) return
          found = unique(result.tokens)
          loading = false
        },
        (err) => !stale && ((error = (err as Error).message), (found = []), (loading = false)),
      )
    const timer = setTimeout(load, q ? 250 : 0)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  })

  async function show() {
    browsing = chain
    pane = 'tokens'
    chainQuery = query = ''
    found = []
    open = true
    await tick()
    // Once it's laid out.
    requestAnimationFrame(() => networks?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
  }

  function browse(next: Chain) {
    pane = 'tokens'
    if (next.id === browsing?.id) return
    browsing = next
    query = ''
    found = []
    if (typing) void tick().then(() => tokenSearch?.focus())
  }

  // Enter takes the first match.
  const onEnter = (event: KeyboardEvent, take: () => void) => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    take()
  }

  function pick(picked: Token) {
    onchange(browsing!, picked)
    open = false
  }
</script>

{#snippet network(c: Chain)}
  {@const sendOnly = side === 'from' && !c.send}
  {@const isOther = c.id === other.id}
  <button
    type="button"
    role="option"
    aria-selected={c.id === browsing?.id}
    aria-disabled={sendOnly}
    disabled={sendOnly}
    title={sendOnly ? `The app can send to ${c.name}, not from it` : isOther ? 'Picking it swaps the two sides' : undefined}
    class={[
      'flex h-9 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] whitespace-nowrap transition-colors outline-none',
      c.id === browsing?.id ? 'bg-foreground/[0.06] font-medium' : 'hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]',
      sendOnly && 'pointer-events-none opacity-45',
    ]}
    onclick={() => browse(c)}
  >
    <ChainIcon chain={c} class="size-5 text-[9px]" />
    <span class="min-w-0 flex-1 truncate">{c.name}</span>
    {#if sendOnly}
      <span class="text-muted-foreground text-xs font-normal">Receive only</span>
    {:else if isOther}
      <span class="text-muted-foreground text-xs font-normal">{otherLabel}</span>
    {:else if !connected(side === 'from' ? c : partner(c), side === 'from' ? partner(c) : c)}
      <span class="text-muted-foreground text-xs font-normal" title="No bridge connects it with {partner(c).name}">No route</span>
    {/if}
  </button>
{/snippet}

<!-- A button like TokenSelect's, with the network under the symbol. -->
<button
  type="button"
  class="raised hover:bg-[color-mix(in_oklch,var(--raised),var(--foreground)_7%)] focus-visible:ring-ring inline-flex h-9 shrink-0 items-center gap-2 rounded-md pr-2 pl-1 text-left outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-60"
  aria-haspopup="dialog"
  aria-label="{label}: {token.symbol} on {chain.name}"
  {disabled}
  onclick={show}
>
  <span class="relative shrink-0">
    <TokenIcon {token} class="size-7 text-xs" />
    <ChainIcon {chain} class="ring-raised absolute -right-1 -bottom-0.5 size-3.5 text-[7px] ring-2" />
  </span>
  <span class="flex min-w-0 flex-col">
    <span class="max-w-24 truncate text-[13px] leading-4 font-medium">{token.symbol}</span>
    <span class="text-muted-foreground max-w-24 truncate text-[11px] leading-4">{chain.name}</span>
  </span>
  <ChevronDownIcon class="text-muted-foreground -ml-0.5 size-4 shrink-0" aria-hidden="true" />
</button>

<Modal bind:open {title} size="lg" class="h-[min(100dvh-2rem,34rem)]" bodyClass="flex min-h-0 overflow-hidden p-0">
  {#if browsing}
    <!-- Networks: a column on wide screens, a page of its own on phones. -->
    <div class={['min-h-0 w-full flex-col sm:flex sm:w-56 sm:shrink-0 sm:border-r', pane === 'chains' ? 'flex' : 'hidden']}>
      <div class="shrink-0 border-b px-4 pb-3">
        <SearchField
          placeholder="Search {chains.length} networks"
          label="Search networks"
          bind:value={chainQuery}
          onkeydown={(event) =>
            onEnter(event, () => {
              const first = [...listed.top, ...listed.rest].find((c) => side === 'to' || c.send)
              if (first && chainQuery.trim()) browse(first)
            })}
        />
      </div>
      {#if !isInjective(other)}
        <p class="text-muted-foreground border-b px-4 py-2 text-xs leading-4">One side is always Injective. Picking another network here moves Injective to the {otherLabel} side.</p>
      {/if}
      <div bind:this={networks} class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5" role="listbox" aria-label="Network">
        {#each listed.top as c (c.id)}{@render network(c)}{/each}
        {#if listed.top.length && listed.rest.length}
          <p class="text-muted-foreground px-2.5 pt-2 pb-1 text-xs">All networks</p>
        {/if}
        {#each listed.rest as c (c.id)}{@render network(c)}{/each}
        {#if !listed.top.length && !listed.rest.length}
          <p class="text-muted-foreground px-2 py-6 text-center text-xs">No network named “{chainQuery.trim()}”.</p>
        {/if}
      </div>
    </div>

    <div class={['min-h-0 min-w-0 flex-1 flex-col sm:flex', pane === 'tokens' ? 'flex' : 'hidden']}>
      <!-- Phones: the network, tapped to change it. -->
      <button type="button" class="hover:bg-foreground/[0.04] flex h-9 shrink-0 items-center gap-2 border-y px-4 text-left text-[13px] font-medium sm:hidden" onclick={() => (pane = 'chains')}>
        <ArrowLeftIcon class="text-muted-foreground size-3.5" />
        <ChainIcon chain={browsing} class="size-5 text-[9px]" />
        <span class="min-w-0 flex-1 truncate">{browsing.name}</span>
        <span class="text-muted-foreground text-[11px] font-normal">Change</span>
      </button>
      <!-- SearchField's look, written out: the input is focused from here and the spinner sits in the field. -->
      <div class="shrink-0 border-b px-4 pb-3 max-sm:pt-3">
        <label class="field">
          <SearchIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <!-- svelte-ignore a11y_autofocus -->
          <input
            bind:this={tokenSearch}
            class="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
            placeholder="Search {browsing.name} tokens or paste an address"
            aria-label="Search tokens"
            autocomplete="off"
            spellcheck="false"
            autofocus={typing}
            bind:value={query}
            onkeydown={(event) => onEnter(event, () => query.trim() && !loading && found[0] && pick(found[0]))}
          />
          {#if loading}<Spinner class="text-muted-foreground size-3.5" />{/if}
        </label>
      </div>

      {#if side === 'from' && !browsing.send}
        <p class="text-muted-foreground border-b px-4 py-2 text-xs leading-4">The app can send to {browsing.name}, not from it.</p>
      {/if}

      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {#if !(side === 'from' && !browsing.send)}
          {#each found as t (t.address)}
            <button
              type="button"
              class="hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left outline-none transition-colors"
              onclick={() => pick(t)}
            >
              <TokenIcon token={t} class="size-6 text-[10px]" />
              <span class="min-w-0 flex-1">
                <span class="flex items-center gap-1.5 text-[13px] leading-4 font-medium">
                  <span class="truncate">{t.symbol}</span>
                  {#if sameToken(t, token)}<CheckIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />{/if}
                  {#if !t.verified}<span class="text-warning shrink-0 text-[11px] font-normal" title="Not on the verified token lists: check the address">unverified</span>{/if}
                </span>
                <span class="text-muted-foreground block truncate text-[11px] leading-4">{t.name}{t.address.length > 12 && !/^0x0+$|^1+$/.test(t.address) ? ` · ${short(t.address)}` : ''}</span>
              </span>
            </button>
          {:else}
            {#if loading}
              {#each { length: 6 }, i (i)}
                <div class="flex h-10 items-center gap-2.5 px-2.5" aria-hidden="true">
                  <span class="skeleton size-6 rounded-full"></span>
                  <span class="flex flex-1 flex-col gap-1.5"><span class="skeleton h-3 w-16 rounded"></span><span class="skeleton h-2.5 w-28 rounded"></span></span>
                </div>
              {/each}
            {:else if error}
              <LoadError class="justify-center py-6" what="these tokens" {error} onretry={() => attempt++} />
            {:else}
              <p class="text-muted-foreground px-2.5 py-6 text-center text-xs">{query.trim() ? 'No tokens found. Try the contract address.' : 'No tokens listed.'}</p>
            {/if}
          {/each}
        {/if}
      </div>
    </div>
  {/if}
</Modal>
