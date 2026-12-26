<script lang="ts">
  import AddIcon from '$lib/icons/add-line.svelte'
  import XIcon from '$lib/icons/close-line.svelte'
  import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
  import { tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { typedAmount } from '$lib/amount-field'
  import Card from '$lib/components/Card.svelte'
  import Check from '$lib/components/Check.svelte'
  import InfoTip from '$lib/components/InfoTip.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import Notice from '$lib/components/Notice.svelte'
  import Section from '$lib/components/Section.svelte'
  import Widget from '$lib/components/Widget.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { addressHint, parseAddress } from '$lib/bridge/address'
  import { wrongChecksum } from '$lib/bridge/eip55'
  import { getSwapQuote, sameAddress, type CosmosChain } from '$lib/bridge/api'
  import { app, chainById } from '$lib/bridge/app.svelte'
  import { addressFromWallet, connectCosmosWallet, cosmosWallet, derivedAddress } from '$lib/bridge/cosmos-wallet.svelte'
  import { short } from '$lib/bridge/evm'
  import { ms } from '$lib/bridge/motion'
  import { cancelPlan, choose, destination, destinationToken, groups, injOf, isMine, loadOnboard, makePlan, MAX_ITEMS, mineOn, onboard, rows, scan, TO, type Row } from '$lib/bridge/onboard.svelte'
  import { fmtUsd } from '$lib/format'
  import { addCurrentSolana, connectSolanaWallet, forgetSolanaAccount, solanaWallet } from '$lib/bridge/solana-wallet.svelte'
  import { addCurrent, connectWallet, forgetAccount, wallet, walletError, type WalletAccount, type WalletInfo } from '$lib/bridge/wallet.svelte'
  import OnboardHoldings from './OnboardHoldings.svelte'
  import OnboardPlan from './OnboardPlan.svelte'
  import ChainIcon from './ChainIcon.svelte'
  import TokenIcon from './TokenIcon.svelte'

  // Consolidate: what the user's wallets hold on every network, in USD, and an amount of it moved into one stable on
  // Injective. The server plans the legs; lib/onboard.svelte.ts runs them.

  // A run left from before a reload is followed even from another tab.
  $effect(() => {
    if (app.view === 'onboard' || onboard.session) void loadOnboard()
  })
  // The list follows the connected wallets while the view is open (a plan on screen stays as it is, unless they change).
  $effect(() => {
    if (app.view !== 'onboard' || !onboard.config || onboard.session || ((onboard.plan || onboard.planning) && onboard.scanned === JSON.stringify(groups()))) return
    JSON.stringify(groups())
    untrack(() => void scan())
  })

  let amountText = $state('')
  let all = $state(false)
  let overrides = $state<Record<string, boolean>>({})
  let gas = $state(true)
  let recipientText = $state('')
  let editingRecipient = $state(false)
  let error = $state('')

  const toChain = $derived(chainById(TO))
  const dest = $derived(destination())
  const toToken = $derived(destinationToken())

  // The user's first account on Injective, unless another recipient is pasted.
  const own = $derived(toChain ? mineOn(toChain) : undefined)
  const recipientValue = $derived(recipientText.trim() || own || '')
  const recipient = $derived(toChain && recipientValue ? parseAddress(toChain, recipientValue) : undefined)

  const list = $derived(rows())
  const picked = $derived(choose(list, all ? 'all' : Number(amountText) || 0, overrides))
  const movable = $derived(list.filter((r) => !r.note && !r.small).reduce((sum, r) => sum + r.usd, 0))
  const selected = $derived([...picked.values()].reduce((sum, p) => sum + p.usd, 0))
  const networks = $derived(new Set([...picked.keys()].map((key) => key.split(':')[0])).size)

  // Ticking a token takes it whole, unticking leaves it out, whatever the amount.
  const toggle = (r: Row) => (overrides = { ...overrides, [r.key]: !picked.has(r.key) })

  // What the field shows: with All, what's ticked.
  const shownAmount = $derived(all ? selected.toFixed(2) : amountText)
  function setAmount(event: Event & { currentTarget: HTMLInputElement }) {
    const typed = typedAmount(event, 2, shownAmount)
    if (typed === shownAmount) return
    amountText = typed
    all = false
  }
  // Everything that can move; the field then shows what's ticked.
  const takeAll = () => (all = true)

  // ---- Recipient ---------------------------------------------------------------------------------------

  function resetRecipient() {
    recipientText = ''
    editingRecipient = false
  }
  // Browsers skip autofocus once something on the page has focus.
  let recipientInput = $state<HTMLInputElement>()
  async function editRecipient() {
    editingRecipient = true
    await tick()
    recipientInput?.focus()
  }

  // ---- Gas on Injective --------------------------------------------------------------------------------

  // Get INJ's minimum buys this much INJ, shown in the gas line.
  let injGas = $state('')
  $effect(() => {
    const getInj = onboard.config?.getInj
    if (app.view !== 'onboard' || !getInj?.enabled || injGas) return
    getSwapQuote(String(Math.max(Number(getInj.min), dest?.gas.starterUsd ?? 0))).then(
      (q) => (injGas = Number(q.inj).toLocaleString('en-US', { maximumFractionDigits: 3 })),
      () => {},
    )
  })
  const gasLine = $derived.by(() => {
    if (!dest || !toChain) return
    const mine = !!recipient && isMine(toChain, recipient)
    // The planner adds gas only for the user's own account there, with Get INJ. Having some already needs no word.
    if (recipient && !mine) return { text: "Gas isn't added for another recipient", optional: false }
    if (recipient && mine && (injOf(recipient)?.usd ?? 0) >= dest.gas.hasGasUsd) return
    if (!onboard.config!.getInj.enabled) return { text: 'You have no INJ there yet, and need some for gas', optional: false }
    if (!wallet.accounts.length) return { text: 'No INJ for gas: Get INJ needs an EVM wallet', optional: false }
    return { text: `Get ${injGas ? `~${injGas} INJ` : 'some INJ'} for gas there, gas free`, optional: true }
  })

  // ---- Review -----------------------------------------------------------------------------------------

  const anyWallet = $derived(!!(wallet.accounts.length || solanaWallet.accounts.length || cosmosWallet.address))
  const problem = $derived.by(() => {
    if (!list.length && onboard.scanning) return 'Reading your balances…'
    if (!movable && !picked.size) return 'Nothing to move'
    if (!picked.size) return 'Enter an amount'
    if (!recipient) return recipientValue ? (wrongChecksum(recipientValue) ? 'Wrong recipient checksum' : 'Enter a valid recipient') : `Add your ${toChain?.name ?? ''} address`
  })
  const askRecipient = $derived(problem === `Add your ${toChain?.name ?? ''} address`)

  function review() {
    if (askRecipient) return editRecipient()
    void makePlan(list, picked, recipient!, gas && !!gasLine?.optional)
  }

  // ---- Wallets ------------------------------------------------------------------------------------------

  // Keplr gives one address for every Cosmos chain of the Hub's key type; asking it on the Hub covers the scanned ones.
  const hub = $derived(chainById('cosmoshub') as CosmosChain | undefined)
  const keplrReady = $derived(!!hub && !!derivedAddress(hub))
  async function connectKeplr() {
    if (!hub) return
    if (!cosmosWallet.connected) return connectCosmosWallet(hub)
    error = ''
    try {
      await addressFromWallet(hub)
    } catch (err) {
      error = walletError(err) ?? ''
    }
  }
  // Every connected account (EVM and Solana ones can be several, each left out with its ×), then the one the wallet is on
  // when it isn't among them, to add, else a way to connect another.
  type Kind = { id: string; label: string; accounts: { address: string; info?: WalletInfo }[]; offer?: string; connect: () => Promise<unknown> | unknown; take?: () => void; forget?: (address: string) => void }
  const listed = (accounts: WalletAccount[], available: WalletInfo[]) => accounts.map((a) => ({ address: a.address, info: available.find((w) => w.id === a.wallet) }))
  const offer = (accounts: WalletAccount[], now?: string) => (now && !accounts.some((a) => sameAddress(a.address, now)) ? now : undefined)
  const kinds = $derived(
    [
      { id: 'evm', label: 'EVM', accounts: listed(wallet.accounts, wallet.available), offer: offer(wallet.accounts, wallet.address), connect: connectWallet, take: addCurrent, forget: forgetAccount },
      onboard.config?.scan.solana && {
        id: 'solana',
        label: 'Solana',
        accounts: listed(solanaWallet.accounts, solanaWallet.available),
        offer: offer(solanaWallet.accounts, solanaWallet.address),
        connect: connectSolanaWallet,
        take: addCurrentSolana,
        forget: forgetSolanaAccount,
      },
      onboard.config?.scan.cosmos.length && { id: 'cosmos', label: 'Keplr', accounts: keplrReady && hub ? [{ address: derivedAddress(hub)!, info: { id: 'keplr', name: 'Keplr' } }] : [], connect: connectKeplr },
    ].filter(Boolean) as Kind[],
  )
  // Most wallets give only the account they're on: another is added by switching to it there.
  let hint = $state<{ kind: string; text: string }>()
  async function addTo(k: Kind) {
    hint = undefined
    const added = await k.connect()
    const name = k.accounts[0]?.info?.name ?? 'your wallet'
    if (added === 0) hint = { kind: k.id, text: `${name} gave only accounts already here: switch accounts in ${name}, and the new one shows up here.` }
  }
  // The wallets line: every account read (one of several can be left out), then what can be added: the account a wallet
  // is on now when it isn't among them, the kinds not connected ("a Solana or Cosmos wallet"), another account of one.
  const accounts = $derived(kinds.flatMap((k) => k.accounts.map((a) => ({ ...a, kind: k }))))
  const offers = $derived(kinds.filter((k) => k.offer))
  const missing = $derived(kinds.filter((k) => !k.offer && !k.accounts.length))
  const more = $derived(kinds.find((k) => !k.offer && k.accounts.length && k.forget))
  const NAMES: Record<string, string> = { evm: 'EVM', solana: 'Solana', cosmos: 'Cosmos' }
  // Each kind of wallet goes by its main chain's logo.
  const KIND_CHAIN: Record<string, string> = { evm: 'ethereum', solana: 'solana', cosmos: 'cosmoshub' }
  const menuItem = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'

  const quiet = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring shrink-0 rounded-sm outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50'
</script>

{#snippet kindIcon(id: string)}
  {@const chain = chainById(KIND_CHAIN[id])}
  {#if chain}<ChainIcon {chain} class="size-4" />{/if}
{/snippet}

{#if onboard.session}
  <div in:fade={{ duration: ms(150) }}>
    <OnboardPlan plan={onboard.session.plan} target={onboard.session} session={onboard.session} />
  </div>
{:else if onboard.plan && onboard.target}
  <div in:fade={{ duration: ms(150) }}>
    <OnboardPlan plan={onboard.plan} target={onboard.target} />
  </div>
{:else if onboard.config && !anyWallet}
  <Card bodyClass="flex flex-col items-center px-4 py-9 text-center">
    <p class="text-muted-foreground">Connect a wallet to see what it holds on every network</p>
    <Button size="sm" class="mt-3 px-3" onclick={connectWallet}>Connect wallet</Button>
    {#if missing.length > 1}
      <p class="text-muted-foreground mt-3 text-xs">
        or a
        {#each missing.slice(1) as k, i (k.id)}{i ? ' or ' : ''}<button type="button" class="text-foreground hover:underline" onclick={() => addTo(k)}>{NAMES[k.id]}</button>{/each}
        wallet
      </p>
    {/if}
    {#if error}<Notice tone="destructive" class="mt-3">{error}</Notice>{/if}
  </Card>
{:else if onboard.config}
  <!-- The accounts whose holdings are read, a chip each; Add connects another. -->
  <div class="flex flex-wrap items-center gap-1.5">
    {#each accounts as a (a.address)}
      {@const kindChain = chainById(KIND_CHAIN[a.kind.id])}
      <span class="inline-flex h-7 items-center gap-1.5 rounded-md border pr-2 pl-1.5 text-xs" title="{a.info?.name ?? a.kind.label}: {a.address}">
        {#if kindChain}<ChainIcon chain={kindChain} class="size-4" />{/if}
        <span class="font-mono">{short(a.address)}</span>
        {#if a.kind.forget && a.kind.accounts.length > 1}
          <button
            type="button"
            class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring -mr-1 flex size-5 items-center justify-center rounded-sm outline-none transition-colors focus-visible:ring-2"
            aria-label="Leave {short(a.address)} out"
            title="Leave this account out"
            disabled={onboard.planning}
            onclick={() => a.kind.forget!(a.address)}><XIcon class="size-3.5" aria-hidden="true" /></button
          >
        {/if}
      </span>
    {/each}
    {#if offers.length || missing.length || more}
      <Menu>
        <MenuTrigger
          disabled={onboard.planning}
          class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.04] data-open:bg-foreground/[0.04] h-7 gap-1 rounded-md border border-dashed bg-transparent px-2 text-xs font-normal transition-colors duration-100"
        >
          <AddIcon class="size-3.5" aria-hidden="true" />Add
        </MenuTrigger>
        <MenuContent align="start" sideOffset={4} class="overlay w-60 p-1">
          {#each offers as k (k.id)}
            <MenuItem class={menuItem} onSelect={() => k.take?.()}>
              {@render kindIcon(k.id)}<span class="min-w-0 flex-1 truncate">Add <span class="font-mono">{short(k.offer)}</span></span><span class="text-muted-foreground text-xs">In your wallet</span>
            </MenuItem>
          {/each}
          {#each missing as k (k.id)}
            <MenuItem class={menuItem} onSelect={() => addTo(k)}>{@render kindIcon(k.id)}{NAMES[k.id]} wallet</MenuItem>
          {/each}
          {#if more}
            <MenuItem class={menuItem} onSelect={() => addTo(more!)}>{@render kindIcon(more.id)}Another {NAMES[more.id]} account</MenuItem>
          {/if}
        </MenuContent>
      </Menu>
    {/if}
  </div>
  {#if hint && !kinds.find((k) => k.id === hint?.kind)?.offer}
    <p class="text-muted-foreground mt-1.5 text-xs">{hint.text}</p>
  {/if}

  <OnboardHoldings class="mt-3" {list} {picked} disabled={onboard.planning} ontoggle={toggle} />

  <form
    class="mt-3"
    onsubmit={(event) => {
      event.preventDefault()
      review()
    }}
  >
    <Widget>
      <!-- The amount's tile, laid out like AmountInput's, in US dollars. -->
      <div class="tile has-[input:focus]:inset-ring-ring p-3 inset-ring inset-ring-transparent transition-shadow">
        <div class="flex h-4 items-center justify-between gap-3 text-xs">
          <span class="text-muted-foreground flex items-center gap-1">
            Amount to move
            <InfoTip label="What moves first" text="Stablecoins go first and gas tokens last. Tick or untick tokens in the list to choose yourself." />
          </span>
          {#if movable}
            <button type="button" class={[quiet, all && 'text-foreground']} aria-pressed={all} disabled={onboard.planning} onclick={takeAll}>All {fmtUsd(movable)}</button>
          {/if}
        </div>
        <label class="mt-1.5 flex h-8 items-center text-2xl tracking-[-0.02em] tabular-nums">
          <span class={shownAmount ? 'text-foreground' : 'text-muted-foreground/50'}>$</span>
          <input
            class="placeholder:text-muted-foreground/50 h-8 w-full min-w-0 bg-transparent outline-none disabled:opacity-60"
            inputmode="decimal"
            autocomplete="off"
            placeholder="0"
            aria-label="Amount to move, in US dollars"
            value={shownAmount}
            oninput={setAmount}
            disabled={onboard.planning}
          />
        </label>
        {#if movable || picked.size}
          <span class="text-muted-foreground mt-1.5 flex h-4 items-center text-xs leading-4 tabular-nums">
            {#if picked.size}
              {#key selected}<span class="settle truncate">{picked.size} token{picked.size === 1 ? '' : 's'} on {networks} network{networks === 1 ? '' : 's'}{!all && Number(amountText) > selected + 0.01 ? `, ${fmtUsd(selected)} in all` : ''}</span>{/key}
            {:else}
              No tokens picked
            {/if}
          </span>
        {/if}
      </div>

      {#if !onboard.planning && (onboard.planError || error)}
        <Notice tone="destructive">{onboard.planError || error}</Notice>
      {:else if !onboard.planning && picked.size >= MAX_ITEMS}
        <Notice>One run moves the {MAX_ITEMS} largest. Run again for the rest.</Notice>
      {/if}

      <Button type="submit" size="lg" class="w-full" disabled={onboard.planning || (!!problem && !askRecipient)}>
        {#if onboard.planning}<Spinner class="size-4" />Planning the route…{:else}{problem ?? `Review moving ${fmtUsd(selected)}`}{/if}
      </Button>
      {#if onboard.planning}
        <p class="text-muted-foreground px-3 pt-1 text-center text-xs leading-4">
          Asking the bridges for every step.
          <button type="button" class="text-foreground hover:underline" onclick={cancelPlan}>Cancel</button>
        </p>
      {/if}

      <!-- Where it all goes: always USDC on Injective, and whose account. -->
      <div class="flex flex-col gap-2 px-3 py-2.5 text-xs leading-4">
        <dl class="rows">
          <div>
            <dt>You receive</dt>
            <dd class="flex items-center gap-1.5">
              {#if toToken}<TokenIcon token={toToken} class="size-4 text-[8px]" />{/if}
              <span class="truncate">{toToken?.symbol ?? 'USDC'} on {toChain?.name ?? 'Injective'}</span>
            </dd>
          </div>
          <div>
            <dt>To</dt>
            {#if editingRecipient}
              <!-- -my-2 keeps the 32px field to the line's height. -->
              <dd class="-my-2 flex flex-1 items-center gap-1.5">
                <input
                  bind:this={recipientInput}
                  class="field text-foreground h-8 font-mono text-xs placeholder:font-sans"
                  aria-invalid={!!recipientText.trim() && !recipient}
                  placeholder={toChain ? addressHint(toChain) : ''}
                  aria-label="Recipient address"
                  autocomplete="off"
                  spellcheck="false"
                  disabled={onboard.planning}
                  bind:value={recipientText}
                />
                <button type="button" class={quiet} aria-label="Send to my wallet" title="Send to my wallet" onclick={resetRecipient}>
                  <XIcon class="size-4" aria-hidden="true" />
                </button>
              </dd>
            {:else if recipientValue}
              <dd class="flex items-center gap-1.5">
                <span class="font-mono" title={recipientValue}>{short(recipientValue)}</span>
                <button type="button" class={quiet} disabled={onboard.planning} onclick={editRecipient}>Change</button>
              </dd>
            {:else}
              <dd><button type="button" class="hover:underline" onclick={editRecipient}>Add your {toChain?.name} address</button></dd>
            {/if}
          </div>
        </dl>
        {#if gasLine?.optional}
          <Check bind:checked={gas} disabled={onboard.planning}>{gasLine.text}</Check>
        {:else if gasLine}
          <p class="text-muted-foreground">{gasLine.text}</p>
        {/if}
      </div>
    </Widget>
  </form>
{:else if onboard.error}
  <Section>
    <LoadError what="the chains and tokens" error={onboard.error} onretry={loadOnboard} />
  </Section>
{:else}
  <!-- The wallets line, the list and the form, while the server's config loads. -->
  <div class="flex flex-col gap-3" aria-hidden="true">
    <div class="skeleton h-7 w-56 rounded-md"></div>
    <div class="skeleton h-40 rounded-md"></div>
  </div>
{/if}
