<script lang="ts">
  import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
  import XIcon from '$lib/icons/close-line.svelte'
  import { tick, untrack } from 'svelte'
  import { fade, slide } from 'svelte/transition'
  import { typedAmount } from '$lib/amount-field'
  import FlipSeam from '$lib/components/FlipSeam.svelte'
  import LoadError from '$lib/components/LoadError.svelte'
  import Notice from '$lib/components/Notice.svelte'
  import Section from '$lib/components/Section.svelte'
  import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
  import Widget from '$lib/components/Widget.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { wallet as hubWallet } from '$lib/wallet/wallet.svelte'
  import { addressHint, parseAddress, walletKind } from '$lib/bridge/address'
  import { wrongChecksum } from '$lib/bridge/eip55'
  import { ApiError, getFees, getQuotes, getTokens, INJECTIVE, isNative, sameAddress, sameToken, tokenBalance, type CctpChain, type Chain, type Fees, type Hex, type Quote, type QuoteBody, type Token } from '$lib/bridge/api'
  import { app, chainById, chainOf, injective, isInjective, listedChain, navigate, setBridgeQuery } from '$lib/bridge/app.svelte'
  import { addressFromWallet, connectCosmosWallet, cosmosWallet } from '$lib/bridge/cosmos-wallet.svelte'
  import { burnOnEvm, cctpFees } from '$lib/bridge/cctp'
  import { amountString, formatToken, formatTokenDown, formatUsdc, forwardHook, parseAmount, short } from '$lib/bridge/evm'
  import { history, historyKey, updateHistory } from '$lib/bridge/history.svelte'
  import { ms } from '$lib/bridge/motion'
  import { bridgesBetween } from '$lib/bridge/reach'
  import { addressesFor, addressOn, addRouteRecent, cosmosConfirmed, cosmosSigner, duration, providerLogo, runSteps, sideOf } from '$lib/bridge/routes'
  import { fmtUsd } from '$lib/format'
  import { accountExists, burnOnSolana, publicKey, solanaKeyHex, solanaMintRecipient, usdcAccount } from '$lib/bridge/solana'
  import { connectSolanaWallet, signSolanaTransaction } from '$lib/bridge/solana-wallet.svelte'
  import { addRecent, failRecent, recent, refresh, sentRecent, setTransfer, type Recent } from '$lib/bridge/transfers.svelte'
  import { connectWallet, waitForReceipt, wallet, walletError } from '$lib/bridge/wallet.svelte'
  import AssetSelect from './AssetSelect.svelte'
  import BridgeTabs from './BridgeTabs.svelte'
  import RouteCard from './RouteCard.svelte'
  import RouteList, { type RouteOption } from './RouteList.svelte'
  import TransferCard from './TransferCard.svelte'
  import { rememberUsual } from './usual'

  // USDC where CCTP reaches; a chain's gas token as the bridges list it.
  const usdcOf = (chain: Chain): Token | undefined =>
    chain.domain !== undefined && 'usdc' in chain && chain.usdc ? { chain: chain.id, address: chain.usdc, symbol: 'USDC', name: 'USD Coin', decimals: 6, verified: true } : undefined
  const nativeOf = (chain: Chain): Token | undefined => chain.native && { chain: chain.id, ...chain.native, verified: true }
  // A chain's token when none is named: USDC where CCTP reaches it, else its gas token.
  const defaultToken = (chain: Chain): Token => usdcOf(chain) ?? nativeOf(chain) ?? { chain: chain.id, address: '', symbol: 'Token', name: '', decimals: 0, verified: false }
  const isUsdc = (token: Token) => {
    const chain = chainById(token.chain)
    const usdc = chain && usdcOf(chain)
    return !!usdc && sameToken(token, usdc)
  }
  const restore = (token: Token | undefined, chain: Chain) => (token?.chain === chain.id ? token : defaultToken(chain))

  // ---- Route ----------------------------------------------------------------------------------------

  // Where the form starts: the route in a shared link, else the last one picked here, else USDC from Ethereum to Injective.
  // Routes saved by earlier versions name chains by CCTP domain (or one side, the other being Injective).
  type SavedToken = Token & { domain?: number }
  type Saved = { from?: string | number; to?: string | number; remote?: number; outbound?: boolean; fromToken?: SavedToken; toToken?: SavedToken }
  const saved = ((): Saved | undefined => {
    try {
      const route = JSON.parse(localStorage.getItem('bridge-route') ?? 'null') as Saved | null
      if (!route || route.remote === undefined) return route ?? undefined
      return route.outbound ? { from: INJECTIVE, to: route.remote } : { from: route.remote, to: INJECTIVE }
    } catch {
      return undefined
    }
  })()
  const savedChain = (ref?: string | number) => (typeof ref === 'number' ? chainOf(ref) : listedChain(chainById(ref)))
  const savedToken = (saved?: SavedToken): Token | undefined => {
    if (!saved) return
    const { priceUsd, ...token } = saved // a saved price is out of date
    if (token.chain) return token
    const chain = chainOf(token.domain)
    return chain && { ...token, chain: chain.id }
  }
  const link = new URLSearchParams(location.search)
  const [linkFrom, linkTo] = [listedChain(chainById(link.get('from'))), listedChain(chainById(link.get('to')))]
  const linked = !!(linkFrom || linkTo)
  const start = linked ? { from: linkFrom, to: linkTo } : { from: savedChain(saved?.from), to: savedChain(saved?.to) }
  const ethereum = chainById('ethereum') ?? app.chains[0]!
  // One side is always Injective. A route between two other networks (an old link, say) keeps its From side and goes to
  // Injective; a missing side is Injective, or Ethereum when the other side is Injective.
  const startFrom = start.from?.id === start.to?.id ? undefined : start.from
  const startTo = startFrom && start.to && !isInjective(startFrom) && !isInjective(start.to) ? undefined : start.to
  const to = startTo ?? (isInjective(startFrom) ? ethereum : injective())
  const from = startFrom ?? (isInjective(to) ? ethereum : injective())

  // A link names USDC and the gas token by symbol, other tokens by address (or symbol). Those are looked up, unless it's
  // the one last used here (coming back to the form from another tab, say).
  function named(chain: Chain, value: string, last?: Token) {
    const [usdc, native, v] = [usdcOf(chain), nativeOf(chain), value.toLowerCase()]
    if (usdc && v === 'usdc') return usdc
    if (native && v === native.symbol.toLowerCase()) return native
    if (last?.chain === chain.id && last.address.toLowerCase() === v) return last
  }
  // The server answers 404 for an address with no token there: found nothing, like an empty list.
  async function lookUp(chain: Chain, value: string) {
    const { tokens } = await getTokens(chain.id, value).catch((err) => {
      if (err instanceof ApiError && err.status === 404) return { tokens: [] as Token[] }
      throw err
    })
    const v = value.toLowerCase()
    return tokens.find((t) => t.address.toLowerCase() === v) ?? tokens.find((t) => t.verified && t.symbol.toLowerCase() === v)
  }
  // A token named for a side the link no longer decides (Injective took its place) is left out.
  const kept = (named: Chain | undefined, chain: Chain) => !named || named.id === chain.id
  const [fromParam, toParam] = [kept(linkFrom, from) ? (link.get('fromToken') ?? '') : '', kept(linkTo, to) ? (link.get('toToken') ?? '') : '']
  const [fromNamed, toNamed] = [fromParam && named(from, fromParam, savedToken(saved?.fromToken)), toParam && named(to, toParam, savedToken(saved?.toToken))]

  let source = $state<Chain>(from)
  let destination = $state<Chain>(to)
  let fromToken = $state<Token>(linked ? fromNamed || defaultToken(from) : restore(savedToken(saved?.fromToken), from))
  let toToken = $state<Token>(linked ? toNamed || defaultToken(to) : restore(savedToken(saved?.toToken), to))

  // Until a linked token is found, the chain's default token stands in for it and the link stays as it is. A change made
  // meanwhile wins. A token the bridges don't list leaves the default, and a notice says so until the route changes.
  let edits = 0
  let looking = $state(false)
  let unlisted = $state('')
  async function linkedToken(chain: Chain, param: string, fallback: Token) {
    const token = await lookUp(chain, param)
    if (edits) return
    if (!token) unlisted ||= `${short(param)} can't be bridged from here, so the form shows ${fallback.symbol}.`
    return token
  }
  if (linked) {
    const lookups = [
      fromParam && !fromNamed && linkedToken(from, fromParam, defaultToken(from)).then((t) => t && (fromToken = t)),
      toParam && !toNamed && linkedToken(to, toParam, defaultToken(to)).then((t) => t && (toToken = t)),
    ].filter((lookup) => lookup instanceof Promise)
    looking = lookups.length > 0
    void Promise.allSettled(lookups).then(() => (looking = false))
  }

  // A first-time visitor's form stays out of the address bar until they pick a route. From then on it's saved, and in the
  // URL to share:
  // /bridge?from=arbitrum&to=injective&fromToken=ETH&toToken=INJ. A chain's default token goes without saying.
  let chosen = $state(linked || !!saved)
  const tokenParam = (chain: Chain, token: Token) => {
    const native = nativeOf(chain)
    return sameToken(token, defaultToken(chain)) ? '' : native && sameToken(token, native) ? token.symbol : token.address
  }
  $effect(() => {
    const route = { from: source.id, to: destination.id, fromToken: $state.snapshot(fromToken), toToken: $state.snapshot(toToken) }
    if (looking) return
    if (!chosen) return setBridgeQuery('')
    localStorage.setItem('bridge-route', JSON.stringify(route))
    const params = new URLSearchParams({ from: source.id, to: destination.id })
    if (tokenParam(source, fromToken)) params.set('fromToken', tokenParam(source, fromToken))
    if (tokenParam(destination, toToken)) params.set('toToken', tokenParam(destination, toToken))
    setBridgeQuery(`?${params}`)
  })

  let amountText = $state('')
  let recipientText = $state('')
  let editingRecipient = $state(false)
  let fast = $state(true)
  let forward = $state(true)
  // How far below its quote another bridge's route may deliver (in bps), kept for next time.
  const SLIPPAGES = [50, 100, 300]
  let slippage = $state(SLIPPAGES.find((bps) => bps === Number(localStorage.getItem('bridge-slippage'))) ?? 50)
  function setSlippage(bps: number) {
    slippage = bps
    localStorage.setItem('bridge-slippage', String(bps))
  }
  let busy = $state('')
  let error = $state('')

  // Picking the other side's chain swaps the two sides. One side is always Injective: picking another network while the
  // other side isn't Injective puts Injective (and its USDC) there.
  function choose(side: 'from' | 'to', chain: Chain, token: Token) {
    const symbol = fromToken.symbol
    if (chain.id === (side === 'from' ? destination : source).id) {
      if (side === 'from') [source, fromToken, destination, toToken] = [chain, token, source, fromToken]
      else [destination, toToken, source, fromToken] = [chain, token, destination, toToken]
    } else if (side === 'from') {
      ;[source, fromToken] = [chain, token]
      if (!isInjective(chain) && !isInjective(destination)) [destination, toToken] = [injective(), defaultToken(injective())]
    } else {
      ;[destination, toToken] = [chain, token]
      if (!isInjective(chain) && !isInjective(source)) [source, fromToken] = [injective(), defaultToken(injective())]
    }
    changed(symbol)
  }
  function flip() {
    const symbol = fromToken.symbol
    ;[source, destination] = [destination, source]
    ;[fromToken, toToken] = [toToken, fromToken]
    changed(symbol)
  }
  // An amount of another token means something else, and an address for another chain goes.
  function changed(symbolBefore: string) {
    edits++
    chosen = true
    error = ''
    unlisted = ''
    if (fromToken.symbol !== symbolBefore) amountText = ''
    if (recipientText.trim() && !parseAddress(destination, recipientText)) resetRecipient()
  }
  function resetRecipient() {
    recipientText = ''
    editingRecipient = false
  }
  // Opens the recipient field with the cursor in it. Browsers skip autofocus once something on the page has focus.
  let recipientInput = $state<HTMLInputElement>()
  async function editRecipient() {
    editingRecipient = true
    await tick()
    recipientInput?.focus()
  }

  // ---- Wallets ------------------------------------------------------------------------------------

  // Injective's Cosmos side, where the Cosmos wallet is connected and the EVM wallet isn't: that wallet signs there.
  const cosmosOnly = (chain: Chain) => (chain.kind === 'evm' && chain.cosmos && cosmosWallet.connected && !wallet.address ? chain.cosmos : undefined)
  const sender = $derived(addressOn(source))

  async function connectFor(picked: Chain) {
    const chain = cosmosOnly(picked) ?? picked
    const kind = walletKind(chain)
    if (kind === 'evm') return connectWallet()
    if (kind === 'solana') return connectSolanaWallet()
    if (chain.kind !== 'cosmos') return
    if (!cosmosWallet.connected) return connectCosmosWallet(chain)
    error = ''
    try {
      await addressFromWallet(chain) // the wallet asks to allow the chain the first time
    } catch (err) {
      error = walletError(err) ?? ''
    }
  }
  // Injective's account is the app's Keplr, Leap or dev key, which the bridge can't sign with: it can receive there (see
  // hubAddressOn), and sending from Injective takes an EVM wallet.
  const hubOnly = (chain: Chain) => chain.id === 'injective' && !!hubWallet.kind && hubWallet.kind !== 'evm' && !cosmosOnly(chain)
  const connectLabel = (chain: Chain) => {
    if (cosmosOnly(chain)) return `Use ${cosmosWallet.connected!.name} on ${chain.name}`
    const kind = walletKind(chain)
    if (kind === 'solana') return 'Connect Solana wallet'
    if (kind !== 'cosmos') return 'Connect wallet'
    return cosmosWallet.connected ? `Use ${cosmosWallet.connected.name} on ${chain.name}` : 'Connect Cosmos wallet'
  }

  // ---- Fees and balance ---------------------------------------------------------------------------

  const feeCache = new Map<string, { at: number; fees: Promise<Fees> }>()
  function loadFees(from: number, to: number, setup: boolean) {
    const key = `${from}:${to}:${setup}`
    let hit = feeCache.get(key)
    if (!hit || Date.now() - hit.at > 60_000) {
      hit = { at: Date.now(), fees: getFees(from, to, setup) }
      feeCache.set(key, hit)
      hit.fees.catch(() => feeCache.delete(key))
    }
    return hit.fees
  }

  let fees = $state<Fees>()
  let feesError = $state('')
  let feesAttempt = $state(0)
  $effect(() => {
    const [from, to, setup] = [source.domain, destination.domain, needsSetup]
    void feesAttempt
    fees = undefined
    feesError = ''
    if (!cctp || from === undefined || to === undefined) return
    let stale = false
    let retry: ReturnType<typeof setTimeout>
    const load = (tries: number) =>
      loadFees(from, to, setup).then(
        (result) => !stale && (fees = result),
        (err) => {
          if (stale) return
          if (tries > 1) retry = setTimeout(() => load(tries - 1), 3000)
          else feesError = (err as Error).message
        },
      )
    void load(3)
    return () => {
      stale = true
      clearTimeout(retry)
    }
  })

  let balance = $state<bigint>()
  let balanceFailed = $state(false)
  let balanceAttempt = $state(0)
  $effect(() => {
    const [chain, address, token] = [source, sender, fromToken.address]
    void balanceAttempt
    balance = undefined
    balanceFailed = false
    if (!address || !token || !chain.send) return
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout>
    // Public RPCs have hiccups: two more tries, a few seconds apart, before giving up.
    const load = (tries: number) =>
      tokenBalance(chain, address, token, controller.signal).then(
        (value) => !controller.signal.aborted && (balance = value),
        () => {
          if (controller.signal.aborted) return
          if (tries > 1) retry = setTimeout(() => load(tries - 1), 3000)
          else balanceFailed = true
        },
      )
    void load(3)
    return () => {
      controller.abort()
      clearTimeout(retry)
    }
  })

  // ---- What can take this transfer -----------------------------------------------------------------

  const bridges = $derived(bridgesBetween(source, destination))
  // Injective's EVM and Cosmos sides are one chain: one account, and one balance for INJ, USDC and the rest.
  const sameInjective = $derived([source.id, destination.id].sort().join() === 'injective,injective-cosmos')
  // Why no route can be found, before asking the bridges.
  const blocked = $derived.by(() => {
    if (!source.send) return { title: `Can't send from ${source.name}`, detail: `${source.name} is a destination only: the app can't sign transactions there. Send from another network.` }
    if (sameInjective)
      return { title: 'Nothing to bridge', detail: 'Injective EVM and Injective (Cosmos) are one chain: your 0x… and inj1… addresses are one account, with one balance.' }
    if (!bridges.length) return { title: 'Route not available', detail: `None of the bridges here connects ${source.name} and ${destination.name}.` }
    if (!fromToken.address || !toToken.address) return { title: 'Pick a token', detail: undefined }
  })

  // ---- CCTP quote ---------------------------------------------------------------------------------

  const amount = $derived(parseAmount(amountText, fromToken.decimals))
  // USDC to USDC can go through CCTP itself; any other pair only through the other bridges.
  const cctp = $derived(isUsdc(fromToken) && isUsdc(toToken))
  const toInjective = $derived(destination.id === 'injective')
  // Fast only pays off where a standard transfer is slow (sources that wait for Ethereum finality).
  const canFast = $derived(fees?.fastBps != null && !!fees.standardTime)
  // To Injective our server mints it. Elsewhere Circle can deliver it for a fee, or the recipient claims it,
  // which this app can only do on EVM chains.
  const canForward = $derived(!toInjective && fees?.forwardFee != null)
  const mustForward = $derived(destination.kind === 'solana')
  const useFast = $derived(canFast && fast)
  const useForward = $derived(canForward && (forward || mustForward))
  // Fast fees get headroom, forwarding fees are kept whole (see cctpFees).
  const cctpFee = $derived(cctpFees(amount ?? 0n, fees, useFast, useForward))
  const forwardFee = $derived(cctpFee.forwardFee)
  const maxFee = $derived(cctpFee.maxFee)
  const fee = $derived(cctpFee.fee)
  const receive = $derived(amount && amount > fee ? amount - fee : 0n)
  // Nobody mints it for the recipient: they claim it on the destination chain.
  const selfClaim = $derived(toInjective ? !app.config!.autoRedeem : !useForward)

  const recipientValue = $derived(recipientText.trim() || addressOn(destination, true) || '')
  const recipient = $derived(recipientValue ? parseAddress(destination, recipientValue) : undefined)

  // CCTP mints into a Solana wallet's USDC account. When it has none yet, Circle's forwarder creates it, for a higher fee.
  let needsSetup = $state(false)
  const solanaAccount = (chain: CctpChain, owner: string) => usdcAccount(publicKey(owner)!, chain as Extract<CctpChain, { kind: 'solana' }>)
  $effect(() => {
    const [to, owner] = [destination, recipient]
    needsSetup = false
    if (to.kind !== 'solana' || !owner) return
    let stale = false
    solanaAccount(to as CctpChain, owner)
      .then(accountExists)
      .then((exists) => !stale && (needsSetup = !exists), () => {})
    return () => (stale = true)
  })

  // ---- Other bridges' quotes ------------------------------------------------------------------------

  // A bridge can have two routes to or from Injective, one on each side.
  const routeKey = (q: Quote) => (q.side ? `${q.provider}:${q.side}` : q.provider)

  // The user's Cosmos accounts the wallet gave, for routes that pass through those chains.
  const known = $derived(Object.keys(cosmosWallet.addresses).length ? { ...cosmosWallet.addresses } : undefined)
  let quotes = $state<Quote[]>([])
  let quoteErrors = $state<string[]>([])
  let quoting = $state(false)
  let comeBack: (() => void) | undefined // asks again when the quotes on screen are older than their refresh
  $effect(() => {
    const body: QuoteBody | undefined = amount
      ? {
          from: source.id,
          to: destination.id,
          fromToken: fromToken.address,
          toToken: toToken.address,
          amount: String(amount),
          sender,
          recipient: recipient && recipient !== sender ? recipient : undefined,
          addresses: known,
          slippageBps: slippage,
        }
      : undefined
    quotes = []
    quoteErrors = []
    quoting = false
    if (!body || blocked || !bridges.some((b) => b !== 'cctp') || !app.config?.providers.length) return
    quoting = true
    const controller = new AbortController()
    const name = (id: string) => app.config?.providers.find((p) => p.id === id)?.name ?? id
    // While a transfer is being sent, the routes on screen stay put. Nothing is asked while the tab is hidden or another
    // view is on screen; coming back to a quote older than the refresh asks again.
    let at = 0
    const load = () =>
      !busy &&
      !document.hidden &&
      app.view === 'bridge' &&
      (at = Date.now()) &&
      getQuotes(body, controller.signal).then(
        (result) => {
          if (controller.signal.aborted) return
          quotes = result.quotes
          quoteErrors = result.errors.map((e) => `${name(e.provider)}: ${e.message}`)
          quoting = false
        },
        (err) => !controller.signal.aborted && ((quoteErrors = [(err as Error).message]), (quoting = false)),
      )
    const delay = setTimeout(load, 400)
    const refresh = setInterval(load, 30_000)
    const back = () => void (Date.now() - at > 30_000 && load())
    comeBack = back
    document.addEventListener('visibilitychange', back)
    return () => {
      controller.abort()
      clearTimeout(delay)
      clearInterval(refresh)
      comeBack = undefined
      document.removeEventListener('visibilitychange', back)
    }
  })
  // The other views (Track, Get INJ) keep this one mounted.
  $effect(() => {
    if (app.view === 'bridge') untrack(() => comeBack?.())
  })

  // What a route charges on top of the amount, in the source chain's gas token (deBridge's fixed fee, say), and in USD at
  // the price its token list has. That's read once a route charges any.
  const chargesGas = $derived(quotes.some((q) => BigInt(q.costNative ?? 0) > 0n))
  let gasPrice = $state<number>()
  $effect(() => {
    const [id, gas] = [source.id, chargesGas ? source.native : undefined]
    gasPrice = undefined
    if (!gas) return
    let stale = false
    getTokens(id, gas.symbol).then(
      ({ popular, tokens }) => !stale && (gasPrice = [...popular, ...tokens].find((t) => sameAddress(t.address, gas.address))?.priceUsd),
      () => {}, // the routes are then compared without it
    )
    return () => (stale = true)
  })
  const chargeUsd = (q?: Quote) => (gasPrice !== undefined && q?.costNative && source.native ? (Number(q.costNative) / 10 ** source.native.decimals) * gasPrice : undefined)
  // As a row; under a cent it isn't worth one. Without a charge, the network fee when the bridge estimates it.
  const cost = (q: Quote) => {
    const dollars = chargeUsd(q) ?? q.costUsd
    if (dollars !== undefined && dollars < 0.01) return
    const gas = nativeOf(source)
    const native = q.costNative && BigInt(q.costNative) > 0n && gas ? `${formatToken(BigInt(q.costNative), gas.decimals)} ${gas.symbol}` : undefined
    return native && dollars ? `${native} (${fmtUsd(dollars)})` : (native ?? (dollars ? fmtUsd(dollars) : undefined))
  }
  // The same in the token that arrives, to compare routes by (0 while a price is missing).
  const charged = (q: Quote) => {
    const dollars = chargeUsd(q)
    const priced = [q, ...quotes].find((o) => o.usdOut && Number(o.amountOut) > 0)
    const unit = isUsdc(toToken) ? 1e-6 : priced ? priced.usdOut! / Number(priced.amountOut) : undefined
    return dollars && unit ? BigInt(Math.round(dollars / unit)) : 0n
  }

  // CCTP with the speed and delivery picked below, and every other bridge's quote. Best first (see score); on a tie, CCTP.
  const options = $derived.by((): RouteOption[] => {
    const list: RouteOption[] = quotes.map((q) => ({
      id: routeKey(q),
      provider: q.provider,
      name: q.name,
      // Out of Injective, a route from its Cosmos side is signed by Keplr where it's connected, else by the EVM wallet (as
      // EIP-712 typed data, see lib/injective-eip712.ts).
      tag: q.side && source.kind === 'evm' && source.cosmos?.id === q.side ? (cosmosWallet.connected ? cosmosWallet.connected.name : 'Cosmos side') : undefined,
      via: q.via?.replace(/\s*\(.*\)$/, ''), // "StargateV2 (Fast mode)" is too long for the row
      out: BigInt(q.amountOut),
      min: BigInt(q.minAmountOut),
      net: BigInt(q.amountOut) - charged(q),
      seconds: q.seconds,
      time: duration(q.seconds),
      // Relay's fee can be negative: it pays for transfers in a direction it needs. Some bridges don't price theirs.
      fee: q.feeUsd === undefined ? undefined : q.feeUsd > 0 ? fmtUsd(q.feeUsd) : 'Free',
      extra: cost(q),
    }))
    if (cctp && fees && amount && receive && maxFee < amount && !(mustForward && !useForward)) {
      const time = useFast || !fees.standardTime ? '< 1 min' : fees.standardTime
      // A fast burn's fee is charged when Circle attests it, up to maxFee: that's what the recipient surely gets.
      list.unshift({
        id: 'cctp',
        provider: 'cctp',
        name: 'Circle CCTP',
        out: receive,
        min: amount - maxFee,
        net: receive,
        seconds: useFast || !fees.standardTime ? 30 : 1200,
        time,
        fee: fee ? `${formatUsdc(fee)} USDC` : 'Free',
        extra: source.kind === 'solana' ? '≈ 0.003 SOL' : undefined, // mostly rent for the account the burn writes to
      })
    }
    // What arrives, less what's paid on top. Waiting counts as 0.01% of the amount a minute, so a route a few cents better
    // but twenty minutes slower doesn't win.
    const score = (o: RouteOption) => o.net * 1_000_000n - o.out * BigInt(Math.min(Math.round((o.seconds / 60) * 100), 500_000))
    return list.sort((a, b) => {
      const [x, y] = [score(a), score(b)]
      return y > x ? 1 : y < x ? -1 : a.id === 'cctp' ? -1 : b.id === 'cctp' ? 1 : a.seconds - b.seconds
    })
  })
  // The user's pick holds until the chains or tokens change.
  let picked = $state<string>()
  let routesOpen = $state(false) // the other routes, listed under the chosen one's row
  $effect(() => {
    void [source, destination, fromToken, toToken]
    picked = undefined
    routesOpen = false
  })
  const selected = $derived(options.find((o) => o.id === picked) ?? options[0])
  const selectedQuote = $derived(quotes.find((q) => routeKey(q) === selected?.id))
  // What the selected route charges in the source chain's gas token, besides the amount.
  const onTop = $derived(BigInt(selectedQuote?.costNative ?? 0))
  const sendsGas = $derived(isNative(source, fromToken.address))
  // The gas token's balance, read when another token is sent and the route charges some of it.
  let gasBalance = $state<bigint>()
  const needsGas = $derived(onTop > 0n && !sendsGas)
  $effect(() => {
    const [chain, address, gas] = [source, sender, needsGas ? source.native?.address : undefined]
    void balanceAttempt
    gasBalance = undefined
    if (!address || !gas) return
    const controller = new AbortController()
    tokenBalance(chain, address, gas, controller.signal).then(
      (value) => !controller.signal.aborted && (gasBalance = value),
      () => {}, // the wallet says so then
    )
    return () => controller.abort()
  })
  // Chains the selected route passes through, where it needs one of the user's addresses.
  const needs = $derived((selectedQuote?.needs ?? []).map((id) => chainById(id)?.name ?? id))

  // Both amounts in USD, and what the transfer loses (or gains) in value on the way, with everything it charges. Between
  // USDC at a dollar each; else as the selected bridge prices them; for a route its bridge didn't price (Across), at the
  // prices another bridge quoted for the same tokens; else at the token lists' prices, which can be hours old: too rough
  // for a change.
  const worth = (value: bigint, token: Token) => {
    const price = isUsdc(token) ? 1 : token.priceUsd
    return price === undefined ? undefined : (Number(value) / 10 ** token.decimals) * price
  }
  type Worth = { in?: number; out?: number; change?: number }
  // Under a cent, prices and pools round too much for a change to mean anything (dust can "gain" 500%).
  const meaningful = (w: Worth): Worth =>
    w.in! >= 0.01 && w.out! >= 0.01 && w.change !== undefined ? { ...w, change: w.change - (chargeUsd(selectedQuote) ?? 0) / w.in! } : { ...w, change: undefined }
  const usdValue = $derived(meaningful(priced()))
  function priced(): Worth {
    const [sent, out] = [amount ? worth(amount, fromToken) : undefined, selected ? worth(selected.out, toToken) : undefined]
    if (isUsdc(fromToken) && isUsdc(toToken)) return { in: sent, out, change: sent && out ? out / sent - 1 : undefined }
    const q = selectedQuote
    if (q?.usdIn && q.usdOut) return { in: q.usdIn, out: q.usdOut, change: q.usdOut / q.usdIn - 1 }
    const other = quotes.find((o) => o.usdIn && o.usdOut)
    if (other && selected) {
      const scaled = (other.usdOut! * Number(selected.out)) / Number(other.amountOut)
      return { in: other.usdIn, out: scaled, change: scaled / other.usdIn! - 1 }
    }
    return { in: sent, out }
  }
  const percent = (change: number) => `${change < 0 ? '−' : '+'}${Math.abs(change * 100).toFixed(2)}%`

  const problem = $derived.by(() => {
    if (blocked) return blocked.title
    if (!amount) return 'Enter an amount'
    // Without a route the balance doesn't matter yet.
    if (!selected) {
      if (quoting) return 'Finding routes…'
      if (cctp && !fees) return feesError ? 'Fees unavailable' : 'Loading fees…'
      if (cctp && mustForward && !useForward) return `Circle can't deliver to ${destination.name} from here`
      if (cctp && fees && maxFee >= amount) return 'Amount is below the fee'
      return 'Route not available'
    }
    // Sending the gas token itself: what the route charges on top comes out of the same balance.
    if (balance !== undefined && amount + (sendsGas ? onTop : 0n) > balance) return `Not enough ${fromToken.symbol}`
    if (gasBalance !== undefined && !sendsGas && onTop > gasBalance) return `Not enough ${source.native!.symbol} for the fee`
    if (!recipient) return recipientValue ? (wrongChecksum(recipientValue) ? 'Wrong recipient checksum' : 'Enter a valid recipient') : `Add your ${destination.name} address`
  })
  // The button then opens the address field.
  const askRecipient = $derived(!!selected && !recipientValue && problem === `Add your ${destination.name} address`)
  // More on why, under the button.
  const hint = $derived.by(() => {
    if (blocked) return blocked.detail
    if (problem !== 'Route not available') return
    const pair = `${fromToken.symbol} on ${source.name} to ${toToken.symbol} on ${destination.name}`
    return `No bridge has a route from ${pair} right now${quoteErrors.length ? ` (${quoteErrors[0]})` : ''}. Try another token or amount.`
  })

  // ---- Bridge -------------------------------------------------------------------------------------

  async function submit() {
    if (!sender) return connectFor(source)
    if (askRecipient) return editRecipient()
    const option = selected
    if (busy || !option) return
    busy = 'One moment…' // before the first wait, so a second click or Enter can't send it twice
    try {
      chosen = true // sending picks the route too
      await (option.id === 'cctp' ? submitCctp() : submitRoute(option))
      if (app.open) rememberUsual(app.open, option.seconds)
    } finally {
      busy = ''
    }
  }

  async function submitCctp() {
    const [from, to, value] = [source as CctpChain, destination as CctpChain, amount!]
    error = ''
    try {
      // Fees on screen can be from long ago (a tab left open): Circle's current ones, and a second look if they moved.
      const current = await loadFees(from.domain, to.domain, needsSetup)
      if (current.fastBps !== fees?.fastBps || current.forwardFee !== fees?.forwardFee) {
        fees = current
        error = "Circle's fee changed: check it and send again."
        return
      }
      // CCTP mints to a Solana wallet's USDC account, not the wallet itself.
      const mintRecipient = to.kind === 'solana' ? await solanaMintRecipient(recipient!, to) : (recipient as Hex)
      if (to.kind === 'solana' && !needsSetup && !(await accountExists(await solanaAccount(to, recipient!)))) {
        needsSetup = true
        error = 'The recipient has no USDC account on Solana yet. Circle can create it, which raises the fee: check it and send again.'
        return
      }
      const burn = { amount: value, destinationDomain: to.domain, mintRecipient, burnToken: from.usdc as Hex, maxFee, minFinalityThreshold: useFast ? 1000 : 2000 }
      const hookData = useForward ? forwardHook(to.kind === 'solana' && needsSetup ? solanaKeyHex(recipient!) : undefined) : undefined
      const sides = { from: from.id, to: to.id, sourceDomain: from.domain, destinationDomain: to.domain, amount: amountString(value, 6), createdAt: Date.now() }
      if (from.kind === 'solana') {
        const sign = (tx: Uint8Array) => signSolanaTransaction(tx, app.config!.network === 'testnet')
        const signature = await burnOnSolana(from, sender!, { ...burn, hookData }, sign, (step) => (busy = step))
        const item = addRecent({ txHash: signature, ...sides, status: 'pending' })
        amountText = ''
        balanceAttempt++
        navigate('bridge', signature)
        void refresh(item)
        return
      }
      const hash = await burnOnEvm(from, burn, hookData, (step) => (busy = step))
      const item = addRecent({ txHash: hash, ...sides, status: 'confirming' })
      amountText = ''
      navigate('bridge', hash)
      follow(from, hash, item)
    } catch (err) {
      error = walletError(err) ?? ''
    }
  }

  // Waits for the source chain to take the transaction, then for the transfer to land.
  function follow(from: Chain, hash: string, item: Recent) {
    const confirmed = from.kind === 'cosmos' ? cosmosConfirmed(from, hash) : waitForReceipt(hash as Hex, from.kind === 'evm' ? from : undefined)
    confirmed.then(
      (ok) => {
        if (ok) {
          if (item.route) sentRecent(item)
          void refresh(item)
        } else failRecent(item, `The transaction failed on ${from.name}.`)
        balanceAttempt++
      },
      () => {},
    )
  }

  // Through another bridge: a fresh quote with the real addresses, then its transactions.
  async function submitRoute(option: RouteOption) {
    const [from, to, value, tokenIn, tokenOut] = [source, destination, amount!, fromToken, toToken]
    const shown = quotes.find((q) => routeKey(q) === option.id)
    const side = shown?.side
    const shownOnTop = BigInt(shown?.costNative ?? 0)
    const [fromSide, toSide] = [sideOf(from, side), sideOf(to, side)]
    error = ''
    try {
      const progress = (label: string) => (busy = label)
      const addresses = fromSide ? { ...known, [fromSide.id]: await cosmosSigner(fromSide, progress) } : known
      busy = 'Getting a fresh quote…'
      const body: QuoteBody = {
        from: from.id,
        to: to.id,
        fromToken: tokenIn.address,
        toToken: tokenOut.address,
        amount: String(value),
        sender,
        recipient,
        addresses,
        slippageBps: slippage,
        providers: [option.provider],
      }
      const pick = ({ quotes }: { quotes: Quote[] }) => quotes.find((q) => routeKey(q) === option.id)
      let fresh = pick(await getQuotes(body))
      if (fresh?.needs?.length) {
        body.addresses = { ...body.addresses, ...(await addressesFor(fresh.needs, progress)) }
        busy = 'Getting a fresh quote…'
        fresh = pick(await getQuotes(body))
      }
      if (!fresh?.steps.length) throw new Error(`${option.name} can't do this transfer right now, pick another route.`)
      // Half a percent of slack (a tenth on what's paid on top); beyond that, show the new price first.
      const charged = BigInt(fresh.costNative ?? 0)
      if (BigInt(fresh.amountOut) * 1000n < option.out * 995n || charged * 10n > shownOnTop * 11n) {
        quotes = quotes.map((q) => (routeKey(q) === option.id ? fresh! : q))
        throw new Error('The price moved: check the new amount and send again.')
      }
      const hash = await runSteps({ chain: from, token: tokenIn, amount: value, onTop: charged }, fresh.steps, progress, app.config!.network === 'testnet')
      const item = addRouteRecent({ hash, from, to, fromSide, toSide, amount: value, fromToken: tokenIn, toToken: tokenOut, quote: fresh })
      amountText = ''
      navigate('bridge', hash)
      if (item.status === 'pending') {
        balanceAttempt++
        void refresh(item)
      } else follow(fromSide ?? from, hash, item)
    } catch (err) {
      error = walletError(err) ?? ''
    }
  }

  // ---- Sent transfer --------------------------------------------------------------------------------

  // Sent from here, or from the wallet's history.
  const opened = $derived(recent.find((r) => r.txHash === app.open) ?? history.transfers.find((t) => historyKey(t) === app.open))
  const heading = $derived.by(() => {
    if (!opened) return ''
    const message = 'createdAt' in opened ? opened.transfer?.message : opened.message
    const claim = !!message && (opened.status === 'restricted' || (opened.status === 'ready' && (opened.destinationDomain !== INJECTIVE || !app.config!.autoRedeem)))
    if (claim) return 'Ready to claim'
    return { confirming: 'Sending', pending: 'On its way', ready: 'Almost there', redeemed: 'Arrived', restricted: 'Needs attention', failed: 'Transfer failed' }[opened.status]
  })

  // The last line of a box, and the links on it.
  const under = 'text-muted-foreground mt-1 flex min-h-4 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs leading-4'
  const action = 'text-foreground/80 hover:text-foreground focus-visible:ring-ring rounded-sm font-medium outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50'
</script>

<!-- An amount in USD, under it: nothing before there's an amount, a shimmer while the bridges price it. -->
{#snippet usdLine(dollars: number | undefined, change?: number)}
  <span class="flex min-w-0 items-center gap-1 tabular-nums">
    {#if dollars !== undefined}
      {#key dollars}<span class="settle">{fmtUsd(dollars)}</span>{/key}
      {#if change !== undefined && Math.abs(change) >= 0.0001}
        <span
          class={change <= -0.05 ? 'text-destructive' : change <= -0.01 ? 'text-warning' : 'text-muted-foreground'}
          title="Value lost (or gained) on the way, fees and price impact included">({percent(change)})</span
        >
      {/if}
    {:else if amount && quoting}
      <span class="skeleton h-3 w-12 rounded"></span>
    {/if}
  </span>
{/snippet}

<!-- A line of the details (in a <dl class="rows">). -->
{#snippet row(label: string, value: string, title?: string)}
  <div>
    <dt>{label}</dt>
    <dd class="truncate" {title}>{value}</dd>
  </div>
{/snippet}

<!-- A choice among a few options, on a line like the others: -my-1.5 keeps the 28px switch to the line's height. -->
{#snippet choice(label: string, value: string, options: { value: string; label: string }[], onchange: (value: string) => void)}
  <div>
    <dt>{label}</dt>
    <dd class="-my-1.5"><SegmentedTabs size="sm" {label} {value} {options} disabled={!!busy} {onchange} /></dd>
  </div>
{/snippet}

<!-- How Circle sends it: the speed where a standard transfer is slow, and who claims it. -->
{#snippet cctpChoices()}
  {#if canFast}
    {@render choice(
      'Speed',
      fast ? 'fast' : 'standard',
      [
        { value: 'fast', label: 'Fast' },
        { value: 'standard', label: 'Standard' },
      ],
      (speed) => (fast = speed === 'fast'),
    )}
  {/if}
  {#if canForward && !mustForward}
    {@render choice(
      'Delivery',
      forward ? 'auto' : 'claim',
      [
        { value: 'auto', label: 'Automatic' },
        { value: 'claim', label: 'Claim myself' },
      ],
      (delivery) => (forward = delivery === 'auto'),
    )}
  {/if}
{/snippet}

{#snippet slippageChoice()}
  {@render choice(
    'Max slippage',
    String(slippage),
    SLIPPAGES.map((bps) => ({ value: String(bps), label: `${bps / 100}%` })),
    (bps) => setSlippage(Number(bps)),
  )}
{/snippet}

{#if opened}
  {@const over = opened.status === 'redeemed' || opened.status === 'failed'}
  <Section title={heading}>
    {#snippet actions()}
      {#if !over}<Button variant="ghost" size="xs" class="-mr-1.5" onclick={() => navigate('bridge')}>New transfer</Button>{/if}
    {/snippet}
    {#if 'route' in opened && opened.route}
      <RouteCard item={{ ...opened, route: opened.route }} />
    {:else}
      <TransferCard item={opened} onupdate={(transfer) => ('createdAt' in opened ? setTransfer(opened, transfer) : updateHistory(transfer))} />
    {/if}
    {#if over}
      <div class="px-3 pb-3"><Button size="lg" class="w-full" onclick={() => navigate('bridge')}>Start another</Button></div>
    {/if}
  </Section>
{:else}
  <form
    onsubmit={(event) => {
      event.preventDefault()
      void submit()
    }}
  >
    <Widget>
      {#snippet header()}<BridgeTabs disabled={!!busy} />{/snippet}
      <!-- The two tiles are laid out like the amount fields of every form (AmountInput): what's sent or arrives with its
           token and network, then its worth on the left and the balance, or the address it goes to, on the right. The button
           is taller than AmountInput's, so the gaps around it are smaller. -->
      <div class="tile has-[input:focus]:inset-ring-ring p-3 inset-ring inset-ring-transparent transition-shadow">
        <span class="text-muted-foreground block text-xs leading-4">From</span>
        <div class="mt-1 flex h-9 items-center gap-3">
          <input
            class="placeholder:text-muted-foreground/50 h-9 w-full min-w-0 flex-1 bg-transparent text-2xl tracking-[-0.02em] tabular-nums outline-none disabled:opacity-60"
            inputmode="decimal"
            autocomplete="off"
            placeholder="0"
            aria-label="Amount"
            value={amountText}
            oninput={(event) => (amountText = typedAmount(event, fromToken.decimals, amountText))}
            disabled={!!busy}
          />
          <AssetSelect
            chain={source}
            token={fromToken}
            chains={app.chains}
            other={destination}
            side="from"
            title="Pick what to send"
            disabled={!!busy}
            onchange={(chain, token) => choose('from', chain, token)}
          />
        </div>
        <div class={under}>
          {@render usdLine(usdValue.in)}
          {#if sender && source.send}
            <span class="flex shrink-0 items-center gap-1.5" in:fade={{ duration: ms(150) }}>
              Balance
              {#if balance !== undefined}
                <span class="settle tabular-nums">{formatToken(balance, fromToken.decimals)}</span>
              {:else if balanceFailed}
                not loaded
                <button type="button" class={action} onclick={() => balanceAttempt++}>Retry</button>
              {:else}
                <span class="skeleton h-3 w-12 rounded"></span>
              {/if}
              <!-- Not for the gas token: the transaction itself needs some of it (Hyperliquid's transfers need no gas). -->
              {#if balance && (!isNative(source, fromToken.address) || source.kind === 'hypercore')}
                <button type="button" class={action} disabled={!!busy} onclick={() => (amountText = amountString(balance!, fromToken.decimals))}>Max</button>
              {/if}
            </span>
          {/if}
        </div>
      </div>

      <FlipSeam onclick={flip} disabled={!!busy} />

      <div class="tile p-3">
        <span class="text-muted-foreground block text-xs leading-4">To</span>
        <div class="mt-1 flex h-9 items-center gap-3">
          {#key selected?.out}
            <span class={['settle block h-9 min-w-0 flex-1 truncate text-2xl leading-9 tracking-[-0.02em] tabular-nums', !selected && 'text-muted-foreground/50']}>
              {selected ? formatToken(selected.out, toToken.decimals) : '0'}
            </span>
          {/key}
          <AssetSelect
            chain={destination}
            token={toToken}
            chains={app.chains}
            other={source}
            side="to"
            title="Pick what to receive"
            disabled={!!busy}
            onchange={(chain, token) => choose('to', chain, token)}
          />
        </div>
        <div class={[under, editingRecipient && !amount && 'hidden']}>
          {@render usdLine(usdValue.out, usdValue.change)}
          {#if !editingRecipient}
            <span class="ml-auto flex min-w-0 items-center gap-1.5">
              {#if recipientValue}
                to <span class="text-foreground font-mono" title={recipientValue}>{short(recipientValue)}</span>
                <button type="button" class={action} disabled={!!busy} onclick={editRecipient}>Change</button>
              {:else if walletKind(destination) && walletKind(destination) === walletKind(source) && !sender}
                to your wallet
                <button type="button" class={action} disabled={!!busy} onclick={editRecipient}>Change</button>
              {:else}
                {#if walletKind(destination)}
                  <!-- The source wallet can't receive here (EVM ↔ Solana ↔ Cosmos): connect one that can, or type an address. -->
                  <button type="button" class={[action, 'truncate']} disabled={!!busy} onclick={() => connectFor(destination)}>{connectLabel(destination)}</button>
                  or
                {/if}
                <button type="button" class={[action, 'shrink-0']} disabled={!!busy} onclick={editRecipient}>{walletKind(destination) ? 'enter an address' : `Add your ${destination.name} address`}</button>
              {/if}
            </span>
          {/if}
        </div>
        {#if editingRecipient}
          <div class="mt-2 flex items-center gap-1.5">
            <input
              bind:this={recipientInput}
              class="field text-foreground font-mono text-xs placeholder:font-sans placeholder:text-[13px]"
              aria-invalid={!!recipientText.trim() && !recipient}
              placeholder={addressHint(destination)}
              aria-label="Recipient address"
              autocomplete="off"
              spellcheck="false"
              disabled={!!busy}
              bind:value={recipientText}
            />
            <button
              type="button"
              class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] focus-visible:ring-ring -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2"
              aria-label="Send to my wallet"
              title="Send to my wallet"
              onclick={resetRecipient}
            >
              <XIcon class="size-4" aria-hidden="true" />
            </button>
          </div>
        {/if}
      </div>

      <!-- What stops or warns, one at a time: the error, then why there's no route, then a token the link named. -->
      {#if error}
        <Notice tone="destructive">{error}</Notice>
      {:else if problem === 'Fees unavailable' && !busy}
        <LoadError what="Circle’s fees" onretry={() => feesAttempt++} />
      {:else if hint && !busy}
        <Notice>{hint}</Notice>
      {:else if unlisted}
        <Notice>{unlisted}</Notice>
      {/if}

      <Button type="submit" size="lg" class="w-full" disabled={!!busy || !!blocked || (!!sender && !!problem && !askRecipient)}>
        {#if busy}<Spinner class="size-4" />{busy}{:else if blocked}{blocked.title}{:else if !sender}{hubOnly(source) ? 'Connect an EVM wallet' : connectLabel(source)}{:else}{problem ?? `Bridge to ${destination.name}`}{/if}
      </Button>

      <!-- What the transfer gives and costs, once there's an amount and a route for it. -->
      {#if amount && !blocked && selected}
        {@const isCctp = selected.id === 'cctp'}
        {@const logo = providerLogo(selected.provider)}
        {@const many = options.length > 1}
        <div class="flex flex-col" transition:slide={{ duration: ms(150) }}>
          <!-- The best route (or the one picked) on one line; it opens to the others, in place. -->
          <button
            type="button"
            class={['flex h-9 items-center gap-2 rounded-md px-3 text-left text-xs leading-4 outline-none transition-colors', many ? 'hover:bg-foreground/[0.04] focus-visible:ring-ring focus-visible:ring-2' : 'pointer-events-none']}
            aria-expanded={many ? routesOpen : undefined}
            aria-label={many ? 'Routes' : undefined}
            disabled={!!busy || !many}
            onclick={() => (routesOpen = !routesOpen)}
          >
            {#if logo}<img src={logo} alt="" class="size-4 shrink-0 rounded-full object-cover" />{/if}
            <span class="min-w-0 flex-1 truncate">
              <span class="text-foreground font-medium">{selected.name}</span>{#if selected.tag}<span class="text-muted-foreground"> ({selected.tag})</span>{/if}<span class="text-muted-foreground">, {selected.time.replace('~', '')}{selected.fee ? `, ${selected.fee === 'Free' ? 'no fee' : `${selected.fee} fee`}` : ''}</span>
            </span>
            {#if many}
              <span class="text-muted-foreground shrink-0 tabular-nums">{options.length} routes</span>
              <ArrowDownIcon class={['text-muted-foreground size-4 shrink-0 transition-transform duration-150', routesOpen && 'rotate-180']} aria-hidden="true" />
            {/if}
          </button>
          {#if routesOpen}
            <!-- Every route, in place: its rows span the box, their text stays in line. -->
            <div class="-mx-1 border-y" transition:slide={{ duration: ms(150) }}>
              <RouteList
                {options}
                selected={selected.id}
                token={toToken}
                disabled={!!busy}
                onselect={(id) => {
                  picked = id
                  routesOpen = false
                }}
              />
            </div>
          {/if}
        <div class="px-3 pt-1 pb-2.5 text-xs leading-4">
          <dl class="rows">
            {@render row('You receive at least', `${formatTokenDown(selected.min, toToken.decimals)} ${toToken.symbol}`)}
            {#if selected.extra}{@render row('Paid on top', selected.extra, `Charged on ${source.name} besides the amount`)}{/if}
            {#if isCctp}
              {@render cctpChoices()}
              {#if selfClaim && !canForward}
                {@render row('Delivery', `You claim it on ${destination.name}`)}
              {:else if mustForward && needsSetup}
                {@render row('Delivery', 'Opens a USDC account')}
              {/if}
            {:else}
              {@render slippageChoice()}
              {#if needs.length}
                {@render row('Also needs', `Your ${needs.join(', ')} address`, 'The route passes through it: your wallet gives the address, in case the transfer stops there')}
              {/if}
            {/if}
            {#if toInjective && (!isCctp || app.config!.autoRedeem)}
              {@render row('Gas on Injective', `Paid by ${isCctp ? 'us' : selected.name}`, 'You need no INJ to receive it')}
            {/if}
          </dl>
        </div>
        </div>
      {:else if amount && !blocked && quoting}
        <!-- The rows' place while the bridges are asked. -->
        <div class="rows px-3 py-2.5" aria-label="Finding routes">
          {#each { length: 3 }, i (i)}
            <div><span class="skeleton h-3 w-20 rounded"></span><span class="skeleton h-3 w-24 rounded"></span></div>
          {/each}
        </div>
      {:else if amount && !blocked && cctp && fees}
        <!-- Below Circle's fee: claiming it oneself costs less, and a standard transfer nothing. -->
        <dl class="rows px-3 py-2.5">{@render cctpChoices()}</dl>
      {:else if amount && !blocked && !cctp}
        <!-- No route: a wider slippage may find one. -->
        <dl class="rows px-3 py-2.5">{@render slippageChoice()}</dl>
      {/if}
    </Widget>
  </form>
{/if}
