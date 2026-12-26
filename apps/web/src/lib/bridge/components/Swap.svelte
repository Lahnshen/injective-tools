<script lang="ts">
  import { slide } from 'svelte/transition'
  import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
  import AmountInput from '$lib/components/AmountInput.svelte'
  import Card from '$lib/components/Card.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import Notice from '$lib/components/Notice.svelte'
  import Widget from '$lib/components/Widget.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { getBalance, getSwapQuote, INJECTIVE, type SwapQuote, type SwapResult } from '$lib/bridge/api'
  import { app } from '$lib/bridge/app.svelte'
  import { formatUsdc, parseUsdc, usdcString } from '$lib/bridge/evm'
  import { getInj, PriceMoved } from '$lib/bridge/get-inj'
  import { ms } from '$lib/bridge/motion'
  import { safeHttps } from '$lib/bridge/safe-url'
  import { connectWallet, wallet, walletError } from '$lib/bridge/wallet.svelte'
  import { toBase } from '$lib/format'
  import { INJ_DECIMALS, INJ_DENOM, USDC_DENOM } from '$lib/injective/config'
  import { usdValue } from '$lib/tokens/tokens.svelte'
  import BridgeTabs from './BridgeTabs.svelte'

  // USDC on Injective to INJ for gas, gas free (see get-inj.ts).

  const MIN = 1_100_000n // the market's minimum order is 1 USDC, plus room for its fee and slippage
  const PRESETS = ['2', '5', '20']

  let amountText = $state('')
  let busy = $state('')
  let error = $state('')
  let done = $state<SwapResult>()

  // Reloaded whenever the tab is opened, so USDC bridged in meanwhile shows up.
  let balance = $state<bigint>()
  let balanceFailed = $state(false)
  let balanceAttempt = $state(0)
  let balanceOf: string | undefined
  $effect(() => {
    const address = wallet.address
    void balanceAttempt
    if (app.view !== 'swap') return
    if (address !== balanceOf) balance = undefined
    balanceOf = address
    balanceFailed = false
    if (!address) return
    let stale = false
    getBalance(INJECTIVE, address).then(
      (result) => !stale && (balance = parseUsdc(result.balance)),
      () => !stale && (balanceFailed = true),
    )
    return () => (stale = true)
  })

  const amount = $derived(parseUsdc(amountText))

  // Quotes follow the amount, after a pause in typing, and refresh while shown (not while the tab is hidden or another
  // Bridge page is open; coming back asks again).
  let quote = $state<SwapQuote>()
  let quoteError = $state('')
  let quoteAttempt = $state(0)
  $effect(() => {
    const value = amount
    void quoteAttempt
    const shown = app.view === 'swap'
    quote = undefined
    quoteError = ''
    if (!value || value < MIN || !shown) return
    let stale = false
    const load = () =>
      !document.hidden &&
      getSwapQuote(usdcString(value)).then(
        (result) => !stale && ((quote = result), (quoteError = '')),
        (err) => !stale && (quoteError = (err as Error).message),
      )
    const delay = setTimeout(load, 300)
    const refresh = setInterval(load, 15_000)
    const back = () => !document.hidden && ((quote = undefined), load())
    document.addEventListener('visibilitychange', back)
    return () => {
      stale = true
      clearTimeout(delay)
      clearInterval(refresh)
      document.removeEventListener('visibilitychange', back)
    }
  })

  const problem = $derived.by(() => {
    if (!amount) return 'Enter an amount'
    if (amount < MIN) return 'At least 1.10 USDC'
    if (balance !== undefined && amount > balance) return 'Not enough USDC'
    if (quoteError) return 'No quote right now'
    if (!quote) return 'Getting a quote…'
  })

  async function submit() {
    if (!wallet.address) return connectWallet()
    error = ''
    try {
      done = await getInj(amount!, (step) => (busy = step), quote?.minInj)
      amountText = ''
      balanceAttempt++
    } catch (err) {
      if (err instanceof PriceMoved) quoteAttempt++ // shows the new price
      error = walletError(err) ?? ''
    } finally {
      busy = ''
    }
  }

  const inj = (value: string, digits = 4) => Number(value).toLocaleString('en-US', { maximumFractionDigits: digits })
  // A minimum, cut (not rounded) to 4 decimals: it must not read more than the order guarantees.
  const injDown = (value: string) => inj(value.replace(/(\.\d{4})\d+$/, '$1'))
</script>

{#snippet row(label: string, value: string)}
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
{/snippet}

{#if done}
  <Card>
    <p class="text-[15px] leading-5 font-medium tabular-nums">{inj(done.inj)} INJ received</p>
    <p class="text-muted-foreground mt-0.5 text-xs">
      In your Injective wallet{#if done.refund}, plus {formatUsdc(parseUsdc(done.refund) ?? 0n)} USDC that didn't fill, sent back{/if}.
    </p>
    {#if safeHttps(done.txUrl)}
      <a class="text-muted-foreground hover:text-foreground mt-2 inline-flex items-center gap-0.5 text-xs" href={safeHttps(done.txUrl)} target="_blank" rel="noopener noreferrer">
        Injective tx<ArrowUpRightIcon class="size-3" aria-hidden="true" />
      </a>
    {/if}
    <Button variant="outline" class="mt-3 w-full" onclick={() => (done = undefined)}>Swap more</Button>
  </Card>
{:else}
  <form
    onsubmit={(event) => {
      event.preventDefault()
      void submit()
    }}
  >
    <Widget>
      {#snippet header()}<BridgeTabs disabled={!!busy} />{/snippet}
      <AmountInput
        label="You pay"
        bind:amount={amountText}
        denom={USDC_DENOM}
        decimals={6}
        tokenSelect={false}
        presets={PRESETS}
        balance={wallet.address ? balance : undefined}
        usd={amount ? Number(usdcString(amount)) : undefined}
        disabled={!!busy}
      />
      <AmountInput
        label="You receive"
        readonly
        amount={quote ? inj(quote.inj) : ''}
        denom={INJ_DENOM}
        decimals={INJ_DECIMALS}
        tokenSelect={false}
        usd={quote ? usdValue(INJ_DENOM, toBase(quote.inj, INJ_DECIMALS) ?? 0n) : undefined}
        loading={!quote && !quoteError && !!amount && amount >= MIN}
      />

      {#if error}
        <Notice tone="destructive">{error}</Notice>
      {:else if quoteError && amount && amount >= MIN}
        <Notice>{quoteError}</Notice>
      {:else if balanceFailed}
        <LoadError what="your USDC balance" onretry={() => balanceAttempt++} />
      {/if}

      <Button type="submit" size="lg" class="w-full" disabled={!!busy || !app.config?.autoRedeem || (!!wallet.address && !!problem)}>
        {#if busy}<Spinner class="size-4" />{busy}{:else if !wallet.address}Connect wallet{:else}{problem ?? 'Swap to INJ'}{/if}
      </Button>

      {#if quote}
        <dl class="rows px-3 py-2.5" transition:slide={{ duration: ms(150) }}>
          {@render row('You receive at least', `${injDown(quote.minInj)} INJ`)}
          {@render row('Rate', `1 INJ ≈ ${Number(quote.price).toLocaleString('en-US', { maximumFractionDigits: 3 })} USDC`)}
          {@render row('Gas on Injective', 'Paid by us')}
        </dl>
      {/if}
    </Widget>
  </form>
{/if}
