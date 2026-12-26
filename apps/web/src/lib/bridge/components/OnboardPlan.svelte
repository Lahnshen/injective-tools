<script lang="ts" module>
  import type { Dropped } from '$lib/bridge/api'
  import { copyText } from '$lib/clipboard'

  const REASONS: Record<Dropped, string> = {
    'too-small': 'Too small for the fees',
    'no-route': 'No route',
    'high-loss': 'Would lose too much',
    illiquid: 'Not enough liquidity',
    'needs-gas': 'No gas to move it',
    'needs-wallet': 'Needs another wallet',
    unsupported: 'Not supported',
  }
</script>

<script lang="ts">
  import ArrowLeftIcon from '$lib/icons/arrow-left-line.svelte'
  import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
  import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
  import { fade, slide } from 'svelte/transition'
  import Badge from '$lib/components/Badge.svelte'
  import Card from '$lib/components/Card.svelte'
  import Section from '$lib/components/Section.svelte'
  import Steps, { type StepState } from '$lib/components/Steps.svelte'
  import Widget from '$lib/components/Widget.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import type { Leg, Plan, Token } from '$lib/bridge/api'
  import { chainById, navigate, txLink } from '$lib/bridge/app.svelte'
  import { formatToken, formatTokenDown, short } from '$lib/bridge/evm'
  import { ms } from '$lib/bridge/motion'
  import { walletKind } from '$lib/bridge/address'
  import { begin, cancelPlan, chooseAccountNow, confirmations, dismiss, finished, isMine, onboard, ownOn, retry, run, skip, stop, walletFor, type LegRun, type Session, type Target } from '$lib/bridge/onboard.svelte'
  import { solanaWallet } from '$lib/bridge/solana-wallet.svelte'
  import { wallet } from '$lib/bridge/wallet.svelte'
  import { duration } from '$lib/bridge/routes'
  import { fmtUsd } from '$lib/format'
  import InfoTip from '$lib/components/InfoTip.svelte'
  import TokenIcon from './TokenIcon.svelte'

  // A plan before it runs, or a run in progress: what arrives, its steps numbered in the order they run (grouped by the
  // network and account they start from), and what's left behind. While running, each step says
  // how it's doing in words, and failed ones can be retried or skipped.
  let { plan, target, session }: { plan: Plan; target: Target; session?: Session } = $props()

  const destination = $derived(chainById(target.to))
  // Whose a network's legs are, where the plan sends from several accounts of a wallet.
  const senders = $derived(target.senders ?? [])
  function ownerOn(id: string, group = 0) {
    const chain = chainById(id)
    const kind = chain && walletKind(chain)
    const many = (kind === 'evm' || kind === 'solana') && new Set(senders.map((a) => a[kind]).filter(Boolean)).size > 1
    return many && chain ? ownOn(chain, senders[group] ?? {}) : undefined
  }
  const groups = $derived.by(() => {
    const byChain = new Map<string, Leg[]>()
    for (const leg of plan.legs) byChain.set(`${leg.group ?? 0}:${leg.from}`, [...(byChain.get(`${leg.group ?? 0}:${leg.from}`) ?? []), leg])
    return [...byChain].map(([key, legs]) => ({ key, chain: chainById(legs[0]!.from), id: legs[0]!.from, owner: ownerOn(legs[0]!.from, legs[0]!.group), legs }))
  })
  // The accounts the wallets sign from: with several of one, the user switches between them as asked.
  const switches = $derived(groups.some((g) => g.owner))
  const runOf = (leg: Leg): LegRun | undefined => session?.legs[leg.id]
  const count = $derived(confirmations(plan.legs))
  // The wallet batches only after upgrading the account (EIP-7702), which it asks about first.
  const upgrade = $derived(Object.values(onboard.support).includes('ready'))
  const done = $derived(session ? plan.legs.filter((l) => runOf(l)?.status === 'done' || runOf(l)?.status === 'skipped').length : 0)
  const over = $derived(!!session && finished(session))
  const failures = $derived(session ? plan.legs.filter((l) => runOf(l)?.status === 'failed').length : 0)
  const moving = $derived(session ? plan.legs.filter((l) => runOf(l)?.status === 'sent').length : 0)
  const tally = $derived(`${done} of ${plan.legs.length} done${moving ? `, ${moving} on the way` : ''}.`)
  // What reached the destination in its token, once the legs that land there are done; the INJ from Get INJ apart.
  const arrived = $derived(
    plan.legs
      .filter((l) => l.to === target.to && l.kind !== 'get-inj' && l.purpose === 'consolidate' && runOf(l)?.status === 'done')
      .reduce((sum, l) => sum + BigInt(runOf(l)!.out ?? l.amountOut), 0n),
  )
  const gotInj = $derived(plan.legs.find((l) => l.kind === 'get-inj' && runOf(l)?.status === 'done'))
  // A run that ended without sending anything arrived nowhere: it isn't shown as done.
  const moved = $derived(plan.legs.some((l) => runOf(l)?.status === 'sent' || runOf(l)?.status === 'done'))
  const landed = $derived(over && moved)
  // Continue has something to do: a leg whose inputs are in (or one declined, asked for again), or transfers to follow.
  const final = (id: string) => ['done', 'skipped'].includes(session?.legs[id]?.status ?? 'done')
  const ready = $derived(plan.legs.some((l) => runOf(l)?.declined || runOf(l)?.status === 'sent' || (runOf(l)?.status === 'waiting' && [...(l.after ?? []), ...(l.inputs ?? [])].every(final))))
  // Funds that go to an address the connected wallets don't hold get a second look before signing.
  const mine = $derived(!!destination && isMine(destination, target.recipient))
  let showDropped = $state(false)

  const amount = (value: string | bigint, token: Pick<Token, 'decimals' | 'symbol'>) => `${formatToken(BigInt(value), token.decimals)} ${token.symbol}`
  const inj = (value: string) => `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 })} INJ`
  function title(leg: Leg) {
    const to = chainById(leg.to)?.name ?? leg.to
    if (leg.kind === 'get-inj') return 'Get INJ for gas'
    if (leg.kind === 'swap') return `Swap ${leg.fromToken.symbol} to ${leg.toToken.symbol}`
    if (leg.purpose === 'refuel') return `Gas for ${to}`
    if (leg.purpose === 'gas') return `${leg.toToken.symbol} for gas on ${to}`
    return `${leg.fromToken.symbol === leg.toToken.symbol ? leg.fromToken.symbol : `${leg.fromToken.symbol} as ${leg.toToken.symbol}`} to ${to}`
  }
  // In and out, as planned until the leg ran, less what its skipped inputs would have brought.
  function flow(leg: Leg) {
    const r = runOf(leg)
    const planned = BigInt(leg.amount)
    const skipped = (leg.inputs ?? []).filter((id) => session?.legs[id]?.status === 'skipped')
    const left = skipped.reduce((sum, id) => sum - BigInt(plan.legs.find((l) => l.id === id)?.amountOut ?? 0), planned)
    const sends = !skipped.length ? planned : left > BigInt(leg.base) ? left : BigInt(leg.base)
    const gets = sends === planned ? BigInt(leg.amountOut) : (BigInt(leg.amountOut) * sends) / planned
    const out = leg.kind === 'get-inj' && r?.out ? inj(r.out) : `${r?.status === 'done' ? '' : '≈ '}${amount(r?.out ?? gets, leg.toToken)}`
    return `${amount(r?.amount ?? sends, leg.fromToken)} → ${out}`
  }
  // Where a step starts and what carries it, and how long it takes once a run shows states where the plan shows times.
  function via(leg: Leg, from: string, owner?: string) {
    const by = leg.kind === 'get-inj' ? '' : `, by ${leg.name.replace(`${from} `, 'the ')}${leg.via ? ` via ${leg.via.replace(/\s*\(.*\)$/, '')}` : ''}`
    return `${leg.from === leg.to ? 'On' : 'From'} ${from}${owner ? ` (${short(owner)})` : ''}${by}${session ? `, ${duration(leg.seconds)}` : ''}`
  }
  // A step's state in words, and how Steps marks it (sent: under way, out of our hands).
  const STATE: Record<LegRun['status'], { word: string; step: StepState }> = {
    waiting: { word: 'Waiting', step: 'todo' },
    running: { word: 'In progress', step: 'active' },
    sent: { word: 'On its way', step: 'waiting' },
    done: { word: 'Done', step: 'done' },
    failed: { word: 'Failed', step: 'error' },
    skipped: { word: 'Skipped', step: 'skipped' },
  }
  // Steps numbered across the groups, in the order they're listed.
  const numbered = $derived(
    groups.flatMap((g) => g.legs.map((leg) => ({ leg, from: g.chain?.name ?? g.id, owner: g.owner, label: title(leg), state: (runOf(leg) ? STATE[runOf(leg)!.status].step : 'todo') as StepState }))),
  )
  // A transfer to another chain opens in the Bridge tab, which follows it; a swap links to the explorer.
  const link = (leg: Leg, r?: LegRun) => (r?.txHash && !r.recentKey && leg.kind === 'swap' ? txLink(chainById(leg.from), r.txHash) : undefined)
  // The run waits for the wallet to switch accounts: the account it's on now, and the wallet asked for the one it waits for.
  const switching = $derived(onboard.running ? onboard.switching : undefined)
  const switchName = $derived(switching?.wallet?.name ?? 'your wallet')
  const switchFrom = $derived(switching && (switching.kind === 'evm' ? wallet.address : solanaWallet.address))
  let choosing = $state(false)
  let chooseError = $state<string>()
  let copied = $state(false)
  // What the wallet said about an account goes with it.
  const switchTo = $derived(switching?.address)
  $effect(() => {
    void switchTo
    chooseError = undefined
  })
  async function choose() {
    choosing = true
    chooseError = undefined
    chooseError = await chooseAccountNow().finally(() => (choosing = false))
  }
  async function copy(address: string) {
    await copyText(address).catch(() => {})
    copied = true
    setTimeout(() => (copied = false), 1500)
  }
  const GAS: Record<Plan['gas']['kind'], string> = { none: 'Not added', 'has-gas': 'You have gas there', stable: 'Paid in the stable', 'get-inj': 'Get INJ, gas free', topup: 'Added to a transfer', leg: 'A small transfer', unavailable: 'Not planned' }
</script>

{#snippet row(label: string, value: string, title?: string, tone = '')}
  <div>
    <dt>{label}</dt>
    <dd class={['truncate', tone]} {title}>{value}</dd>
  </div>
{/snippet}

<div class="flex flex-col gap-3">
  {#if !session}
    <button class="text-muted-foreground hover:text-foreground flex items-center gap-1 self-start text-xs leading-4 transition-colors" onclick={cancelPlan}>
      <ArrowLeftIcon class="size-3.5" aria-hidden="true" />Change the selection
    </button>
  {/if}

  <!-- What arrives, and what it costs. -->
  <Widget>
    <!-- The arriving amount, on a tile laid out like AmountInput's. -->
    <div class="tile p-3">
      <span class="text-muted-foreground block text-xs leading-4">{landed ? 'Arrived' : 'You receive'}</span>
      <div class="mt-1.5 flex h-8 items-center gap-3">
        {#key landed ? arrived : plan.summary.amountOut}
          <span class={['settle block h-8 min-w-0 flex-1 truncate text-2xl leading-8 tracking-[-0.02em] tabular-nums', over && !moved && 'text-muted-foreground line-through decoration-1']}>
            {landed ? '' : '≈ '}{formatToken(landed ? arrived : BigInt(plan.summary.amountOut), target.toToken.decimals)}
          </span>
        {/key}
        <span class="flex h-8 shrink-0 items-center gap-2 font-medium"><TokenIcon token={target.toToken} class="size-5 text-[9px]" />{target.toToken.symbol}</span>
      </div>
      <span class="text-muted-foreground mt-1.5 block truncate text-xs leading-4 tabular-nums">
        {#if landed}{gotInj ? `On ${destination?.name}, plus ${inj(session!.legs[gotInj.id]!.out ?? '0')} for gas` : `On ${destination?.name}`}{:else if over}Nothing was sent{:else}At least {formatTokenDown(BigInt(plan.summary.minAmountOut), target.toToken.decimals)} on {destination?.name}, from {fmtUsd(plan.summary.usdIn)}{/if}
      </span>
    </div>

    {#if !session}
      <Button size="lg" class="w-full" disabled={!plan.legs.length} onclick={begin}>
        {plan.legs.length ? 'Start' : 'Nothing to move'}
      </Button>
    {/if}

    <div class="flex flex-col gap-2 px-3 py-2.5 text-xs leading-4">
      <dl class="rows">
        <div>
          <dt>To</dt>
          <dd class="flex items-center gap-1.5" title={target.recipient}>
            {#if !mine}<Badge tone="warning">Not your wallet</Badge>{/if}
            <span class="truncate font-mono">{short(target.recipient)}</span>
          </dd>
        </div>
        {#if !over}
          {@render row('Fees', fmtUsd(plan.summary.feesUsd + plan.summary.costUsd), `Bridges ${fmtUsd(plan.summary.feesUsd)}, gas on the way ${fmtUsd(plan.summary.costUsd)}`)}
          {#if plan.legs.length}{@render row('Time', duration(plan.summary.seconds), 'The longest chain of steps, end to end')}{/if}
          {#if plan.gas.kind !== 'none' || plan.gas.detail}
            {@render row(`Gas on ${destination?.name}`, GAS[plan.gas.kind], plan.gas.detail, plan.gas.kind === 'unavailable' ? 'text-warning' : '')}
          {/if}
          {#if plan.legs.length}{@render row('Wallet confirmations', `${count}`, 'At most: approvals the wallet already has are skipped')}{/if}
        {/if}
        {#if plan.dropped.length}
          <div>
            <dt>Left behind</dt>
            <dd>
              <button type="button" class="hover:text-foreground/80 focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm outline-none transition-colors focus-visible:ring-2" aria-expanded={showDropped} onclick={() => (showDropped = !showDropped)}>
                {plan.dropped.length}{plan.dropped.some((d) => d.usd) ? `, ${fmtUsd(plan.dropped.reduce((sum, d) => sum + (d.usd ?? 0), 0))}` : ''}
                <ChevronDownIcon class={['text-muted-foreground size-3 transition-transform duration-200', showDropped && 'rotate-180']} aria-hidden="true" />
              </button>
            </dd>
          </div>
        {/if}
      </dl>
      {#if plan.dropped.length && showDropped}
        <ul class="flex flex-col gap-1.5" transition:slide={{ duration: ms(150) }}>
          {#each plan.dropped as d, i (i)}
            {@const chain = chainById(d.chain)}
            {@const connect = d.reason === 'needs-wallet' && chain && !session ? walletFor(chain) : undefined}
            {@const owner = ownerOn(d.chain, d.group)}
            <li class="flex items-center gap-2" title={d.detail}>
              <TokenIcon token={d.token} class="size-4 text-[8px]" />
              <span class="min-w-0 flex-1 truncate">
                {d.token.symbol} on {chain?.name ?? d.chain}{owner ? ` (${short(owner)})` : ''}{d.usd !== undefined ? `, ${fmtUsd(d.usd)}` : ''}
                <span class="text-muted-foreground">, {(REASONS[d.reason] ?? d.reason).toLowerCase()}</span>
              </span>
              <!-- Connecting it reads the holdings again, and the plan is made again with it. -->
              {#if connect}
                <button type="button" class="text-foreground shrink-0 hover:underline" onclick={connect.connect}>{connect.label}</button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if !session}
        {#if upgrade}
          <p class="text-muted-foreground flex items-center gap-1.5">
            Your wallet may offer to batch each network's steps.
            <InfoTip
              label="About batching"
              text="Your wallet can confirm each network's steps at once if you let it upgrade your account to its smart account. Declining is fine: the steps then go one by one."
            />
          </p>
        {/if}
        {#if switches}
          <p class="text-muted-foreground flex items-center gap-1.5">
            These steps send from several of your accounts.
            <InfoTip label="About switching accounts" text="Your wallet signs from the account it's on, so switch accounts in it when asked: each account's steps go together." />
          </p>
        {/if}
        <p class="text-muted-foreground">Every step is quoted again first, and stops if 0.5% worse.</p>
      {/if}
    </div>
  </Widget>

  {#if plan.legs.length}
    <Section title="Steps">
      {#snippet actions()}
        {#if session}<span class="text-muted-foreground text-xs tabular-nums">{done} of {plan.legs.length} done</span>{/if}
      {/snippet}
      <Steps class="py-3" label="Steps" numbered steps={numbered}>
        {#snippet end({ leg })}
          {@const r = runOf(leg)}
          {#if r?.status === 'done' && r.recentKey}
            <button class="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2" onclick={() => navigate('bridge', r.recentKey)}>Details</button>
          {:else if r?.status === 'done' && link(leg, r)}
            <a class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-0.5 rounded-sm outline-none focus-visible:ring-2" href={link(leg, r)} target="_blank" rel="noopener noreferrer">
              Transaction<ArrowUpRightIcon class="size-3" aria-hidden="true" />
            </a>
          {:else if r}{STATE[r.status].word}{:else}{duration(leg.seconds)}{/if}
        {/snippet}
        {#snippet below({ leg, from, owner })}
          {@const r = runOf(leg)}
          <!-- A step that's over folds to its one line. -->
          {#if r?.status !== 'done' && !(r?.status === 'skipped' && !r.error)}
            <div transition:slide={{ duration: ms(180) }}>
              <p class="text-muted-foreground truncate text-xs leading-4 tabular-nums" title={flow(leg)}>{flow(leg)}</p>
              <p class="text-muted-foreground truncate text-xs leading-4">{via(leg, from, owner)}</p>
            </div>
          {/if}
          {#if r?.status === 'running' && onboard.current === leg.id && onboard.action}
            <p class="mt-1 text-xs leading-4" in:fade={{ duration: ms(120) }}>{onboard.action}</p>
          {:else if r?.status === 'sent' && r.recentKey}
            <button class="text-foreground mt-1 text-xs hover:underline" onclick={() => navigate('bridge', r.recentKey)}>Follow it</button>
          {:else if r?.status === 'failed'}
            <p class="text-destructive mt-1 text-xs leading-4" transition:slide={{ duration: ms(150) }}>{r.error}</p>
            <div class="mt-1.5 flex gap-1.5">
              <Button size="xs" variant="outline" disabled={onboard.running || onboard.elsewhere} onclick={() => retry(leg.id)}>Retry</Button>
              <Button size="xs" variant="ghost" class="text-muted-foreground" disabled={onboard.elsewhere} onclick={() => skip(leg.id)}>Skip</Button>
            </div>
          {:else if r?.status === 'skipped' && r.error}
            <p class="text-muted-foreground mt-1 text-xs leading-4">{r.error}</p>
          {/if}
        {/snippet}
      </Steps>
    </Section>
  {/if}

  <!-- Before the run, its Start button is in the box above. -->
  {#if session && (onboard.running || onboard.elsewhere)}
    <!-- Until the wallet is on the account the next step sends from, nothing happens there: this says so where it stays in
         view, and what to do. -->
    {#if switching}
      <div class="sticky bottom-3 z-10" role="status" in:fade={{ duration: ms(120) }}>
        <Card class="shadow-lg">
          <div class="flex items-start gap-3">
            {#if switching.wallet?.icon}<img src={switching.wallet.icon} alt="" class="size-6 shrink-0 rounded-md" />{/if}
            <div class="min-w-0 flex-1">
              <p class="leading-5 font-medium">
                Switch {switchName} to <span class="font-mono" title={switching.address}>{short(switching.address)}</span>
              </p>
              <p class="text-muted-foreground mt-1 text-xs">
                The next step sends from this account{switchFrom ? `; ${switchName} is on ${short(switchFrom)}` : ''}. Once it switches, {switchName} asks you to sign.
              </p>
              {#if switching.wallet?.id === 'io.rabby'}
                <p class="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                  In Rabby, switch on this site's row at the bottom of its window.
                  <InfoTip
                    label="Switching in Rabby"
                    text="With “Switch Dapp Address Independently” on, Rabby's main address doesn't change this site's: switch on this site's row. Or choose it here, and Rabby asks to connect this site again with the address to pick."
                  />
                </p>
              {:else if switching.kind === 'solana'}
                <p class="text-muted-foreground mt-1 text-xs">An account this site wasn't connected to has to be connected first: Connect asks {switchName} to.</p>
              {/if}
              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={choosing} onclick={choose}>
                  {#if choosing}<Spinner class="size-3.5" />{/if}{switching.kind === 'solana' ? 'Connect it' : `Choose it in ${switchName}`}
                </Button>
                <Button size="sm" variant="ghost" class="text-muted-foreground" onclick={() => copy(switching.address)}>{copied ? 'Copied' : 'Copy address'}</Button>
              </div>
              {#if chooseError}<p class="text-destructive mt-2 text-xs leading-snug" transition:slide={{ duration: ms(150) }}>{chooseError}</p>{/if}
            </div>
          </div>
        </Card>
      </div>
    {/if}
    <!-- Another tab running it: this one only shows it. -->
    <Card bodyClass="flex flex-col gap-2">
      <div class="flex items-center gap-3" in:fade={{ duration: ms(120) }}>
        <p class="text-muted-foreground flex min-w-0 flex-1 items-center gap-2 text-xs">
          <Spinner class="size-3.5 shrink-0" /><span class="truncate">{onboard.elsewhere ? 'Running in another tab…' : onboard.stopping ? 'Stopping after this step…' : onboard.action || 'Working…'}</span>
        </p>
        {#if !onboard.elsewhere}<Button variant="outline" size="sm" disabled={onboard.stopping} onclick={stop}>Stop</Button>{/if}
      </div>
      <p class="text-muted-foreground text-xs">{tally} Steps already sent can't be undone.</p>
    </Card>
  {:else if session && over}
    <Card bodyClass="flex items-center gap-3">
      <p class="text-muted-foreground min-w-0 flex-1 text-xs">
        {!moved ? 'Nothing was sent: your holdings stay where they are.' : failures ? `Done, but ${failures} step${failures === 1 ? '' : 's'} failed: what they held stays on its network.` : 'All done.'}
      </p>
      <Button variant="outline" size="sm" onclick={dismiss}>Consolidate again</Button>
    </Card>
  {:else if session}
    <Card bodyClass="flex flex-col items-start gap-2">
      <div class="flex w-full items-center gap-3">
        <p class="text-muted-foreground min-w-0 flex-1 text-xs">
          {ready || !failures ? (session.paused ?? 'Transfers on their way.') : 'A failed step holds up the ones after it: retry or skip it.'}
          <span class="tabular-nums">{tally}</span>
        </p>
        {#if ready}<Button size="sm" onclick={run}>Continue</Button>{/if}
      </div>
      <!-- Always a way out: what was sent keeps going, and the rest stays where it is. -->
      <button class="text-muted-foreground hover:text-foreground text-xs hover:underline" onclick={dismiss}>End this run here</button>
    </Card>
  {/if}
</div>
