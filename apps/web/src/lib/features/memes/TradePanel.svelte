<script lang="ts">
	import ArrowRightIcon from '$lib/icons/arrow-right-line.svelte'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Card from '$lib/components/Card.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import SideSwitch from '$lib/components/SideSwitch.svelte'
	import SlippageSetting from '$lib/components/SlippageSetting.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import Widget from '$lib/components/Widget.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtAmount, fmtPct, fmtRaw, fmtUsd, toBase, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, GAS_RESERVE, spendable } from '$lib/injective/gas'
	import { canSendEvm, sendEvmTx, type TxResult } from '$lib/injective/tx'
	import { balances, knownBalance } from '$lib/stores/balances.svelte'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { openWalletPicker, wallet, type Hex } from '$lib/wallet/wallet.svelte'
	import { curveFor, curveQuote, curveTxs, type CurveQuote, type CurveVenue, type EvmCall } from './curves'
	import { allowance, balanceOf } from './evm'
	import { LAUNCHPAD_NAME, type MemeLaunchDetail, type MemeTrade } from './types'

	// Buy or sell a coin on its launchpad: amount in the quote asset (buy) or the coin (sell), a live quote (400 ms after
	// typing, then every 10 s), slippage, then the approve and trade transactions one after the other. The form is locked
	// while they run, and every transaction is checked against the page (same coin, same account) before it goes to the
	// wallet, with a fresh quote and deadline, and never for less than the minimum shown when the button was pressed.
	// Coins that can't trade here say why and where they trade. It's a Widget: Buy | Sell in their colours, the amount tile
	// with presets, what you get, the button in its side's colour, then the details. Under it, what the account holds of the
	// coin and what that's worth (what it paid isn't known: no average cost).
	// Props: launch, onTraded?(trade) (a confirmed trade as quoted, so the page can list it before the API does).
	let { launch, onTraded }: { launch: MemeLaunchDetail; onTraded?: (trade: MemeTrade) => void } = $props()

	/** Buy presets in the quote: dollars for a stablecoin, else small amounts (0.1, 0.5, 1 INJ). */
	const STABLES = new Set(['USDC', 'USDT', 'SAI'])
	const QUOTE_ACCOUNT: Hex = '0x000000000000000000000000000000000000dEaD'
	/** After an approval, how often the trade is rebuilt while the node hasn't seen the new allowance yet. */
	const APPROVAL_CHECKS = 4

	const token = $derived(launch.token)
	let venue = $state<CurveVenue | null | undefined>()
	let venueError = $state('')
	let venueAttempt = $state(0)
	let side = $state<'buy' | 'sell'>('buy')
	let amount = $state('')
	let slippage = $state(100)
	let quote = $state<CurveQuote>()
	let quoting = $state(false)
	let quoteError = $state('')
	let needsApprove = $state(false)
	let busy = $state(false)
	/** What the running trade is doing, and whether the wallet is waiting for the user. */
	let step = $state<{ text: string; wallet: boolean }>()
	/** An approval that went through for a trade that wasn't sent: the next press sends the trade alone. */
	let approved = $state<{ side: 'buy' | 'sell'; amount: bigint }>()

	/** False once the panel is gone (the page moved to another coin or away): nothing more goes to the wallet. */
	let alive = true
	$effect(() => () => {
		alive = false
	})

	$effect(() => {
		const t = token
		void venueAttempt
		venue = undefined
		venueError = ''
		curveFor(t).then(
			(v) => t === token && (venue = v),
			(err) => t === token && (venueError = err instanceof Error ? err.message : 'Could not load the market.'),
		)
	})

	const quoteDenom = $derived(venue?.quoteDenom ?? launch.quote.denom)
	const quoteSymbol = $derived(venue?.quoteSymbol ?? launch.quote.symbol)
	const quoteDecimals = $derived(venue?.quoteDecimals ?? launch.quote.decimals)
	const inDecimals = $derived(side === 'buy' ? quoteDecimals : 18)
	const outDecimals = $derived(side === 'buy' ? 18 : quoteDecimals)
	const outSymbol = $derived(side === 'buy' ? launch.symbol : quoteSymbol)
	// The coin is shown with its icon when the token list knows it; otherwise its symbol is in the label.
	const inDenom = $derived(side === 'buy' ? quoteDenom : tokens.byDenom[launch.denom] ? launch.denom : undefined)
	const amountBase = $derived(toBase(amount, inDecimals) ?? 0n)
	const outDenom = $derived(side === 'buy' ? (tokens.byDenom[launch.denom] ? launch.denom : undefined) : quoteDenom)
	const presets = $derived(side === 'sell' ? ['25%', '50%', '75%', 'Max'] : STABLES.has(quoteSymbol) ? ['1', '5', '10'] : ['0.1', '0.5', '1'])

	// --- balances: the shared store (bank, and plain ERC-20s such as meme coins); undefined until it has loaded ---

	const stored = (denom: string) => {
		const b = [...balances.bank, ...balances.evm].find((x) => x.denom === denom)
		return b ? BigInt(b.amount) : undefined
	}
	const quoteBalance = $derived(knownBalance(quoteDenom))
	/** Buying with INJ keeps the app-wide gas reserve (a curve buy costs ~0.0003 INJ: ≤1.5M gas at 0.16 gwei). */
	const keepsGas = $derived(side === 'buy' && quoteDenom === INJ_DENOM)
	const quoteSpendable = $derived(spendable(quoteDenom, quoteBalance))

	// The store's ERC-20 list comes from Blockscout, which can take a while to see a first buy: while it doesn't list the
	// coin, its balance is read from the contract (again each time the store refreshes).
	const listed = $derived(wallet.evmAddress && balances.updatedAt ? stored(launch.denom) : undefined)
	let direct = $state<{ token: Hex; owner: Hex; amount: bigint }>()
	$effect(() => {
		const t = token
		const owner = wallet.evmAddress
		void balances.updatedAt
		if (!owner || listed !== undefined) return
		let stale = false
		balanceOf(t, owner).then(
			(amount) => !stale && (direct = { token: t, owner, amount }),
			() => {},
		)
		return () => {
			stale = true
		}
	})
	const coinBalance = $derived.by(() => {
		const owner = wallet.evmAddress
		if (!owner) return undefined
		if (listed !== undefined) return listed
		return direct && direct.token === token && direct.owner === owner ? direct.amount : undefined
	})

	const inBalance = $derived(side === 'buy' ? quoteBalance : coinBalance)
	/** What Max may spend; only set when it is less than the balance (INJ buys), so the field says "Available" with why. */
	const inMax = $derived(keepsGas ? quoteSpendable : undefined)
	const evmReady = $derived(canSendEvm())
	const cosmosOnly = $derived(!!wallet.injectiveAddress && !evmReady)

	// --- quote: 400 ms after the input settles, then every 10 s while the tab is visible ---

	/** Numbers each quote request: only the latest one's answer is shown. */
	let quoteSeq = 0
	$effect(() => {
		const v = venue
		const s = side
		const amt = amountBase
		const account = wallet.evmAddress
		quote = undefined
		quoteError = ''
		needsApprove = false
		if (!v?.tradable || amt <= 0n) return void (quoting = false)
		quoting = true
		let cancelled = false
		async function run() {
			const seq = ++quoteSeq
			const current = () => !cancelled && seq === quoteSeq
			try {
				const q = await curveQuote(v!, s, amt, account ?? QUOTE_ACCOUNT)
				if (!current()) return
				quote = q
				quoteError = ''
				const spends = s === 'buy' ? (v!.nativeQuote ? undefined : v!.quoteToken) : v!.token
				if (account && spends) {
					const allowed = await allowance(spends, account, v!.contract)
					if (current()) needsApprove = allowed < amt
				}
			} catch (err) {
				if (!current()) return
				quote = undefined
				quoteError = err instanceof Error ? err.message : 'Could not get a quote.'
			} finally {
				if (current()) quoting = false
			}
		}
		const first = setTimeout(run, 400)
		const again = setInterval(() => document.visibilityState === 'visible' && void run(), 10_000)
		return () => {
			cancelled = true
			clearTimeout(first)
			clearInterval(again)
		}
	})

	const minOut = $derived(quote ? (quote.amountOut * BigInt(10_000 - slippage)) / 10_000n : undefined)
	const receiveUsd = $derived.by(() => {
		if (!quote) return undefined
		if (side === 'sell') return usdValue(quoteDenom, quote.amountOut)
		return launch.priceUsd === undefined ? undefined : Number(toHuman(quote.amountOut, 18)) * launch.priceUsd
	})
	const inUsd = $derived(amountBase > 0n ? (side === 'buy' ? usdValue(quoteDenom, amountBase) : launch.priceUsd !== undefined ? Number(amount) * launch.priceUsd : undefined) : undefined)
	const short = $derived(inBalance !== undefined && amountBase > inBalance)

	const problem = $derived.by(() => {
		if (amountBase <= 0n) return 'Enter an amount'
		if (short) return `Not enough ${side === 'buy' ? quoteSymbol : launch.symbol}`
		if (inMax !== undefined && amountBase > inMax) return `Keep ${fmtRaw(GAS_RESERVE, 18)} INJ for fees`
		if (quoteError) return 'Can’t trade this amount'
		if (!quote) return 'Getting a quote…'
		if (quote.amountOut === 0n) return 'Amount too small'
		return ''
	})
	const approvedHere = $derived(!!approved && approved.side === side && approved.amount === amountBase)

	function choose(next: 'buy' | 'sell') {
		side = next
		amount = ''
	}

	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

	async function run(): Promise<TxResult> {
		// Everything the trade is for, fixed when the button is pressed (the form is locked until it ends).
		const v = venue!
		const account = wallet.evmAddress!
		const s = side
		const amt = amountBase
		const bps = slippage
		const promised = minOut!
		const receives = (raw: bigint) => `${fmtRaw(raw, outDecimals)} ${outSymbol}`
		const t = token
		const verb = s === 'buy' ? 'Buy' : 'Sell'
		const symbol = launch.symbol
		const check = () => {
			if (!alive || t !== token) throw new Error('Not sent: you left this coin’s page.')
			if (wallet.evmAddress !== account) throw new Error('Not sent: the wallet’s account changed.')
		}
		/** A fresh quote and the calls for it (deadline from now), its floor the promised minimum or the quote's own, if higher. */
		const build = async () => {
			const q = await curveQuote(v, s, amt, account)
			if (q.amountOut <= 0n) throw new Error('This amount is too small to trade.')
			if (q.amountOut < promised) {
				quote = q
				throw new Error(`The price moved: it now pays ${receives(q.amountOut)}, less than the minimum shown (${receives(promised)}).`)
			}
			const own = (q.amountOut * BigInt(10_000 - bps)) / 10_000n
			const floor = own > promised ? own : promised
			return { q, calls: await curveTxs(v, s, amt, floor, account) }
		}
		busy = true
		approved = undefined
		let sentApproval = false
		let sentTrade = false
		try {
			step = { text: 'Getting a fresh quote…', wallet: false }
			let { q, calls } = await build()
			if (calls.length > 1) {
				step = { text: `approve ${s === 'buy' ? quoteSymbol : symbol} (1 of 2)`, wallet: true }
				check()
				for (const call of calls.slice(0, -1)) await sendEvmTx(call)
				sentApproval = true
				// The allowance is on chain now: a failure from here leaves it, and the next press sends the trade alone.
				approved = { side: s, amount: amt }
				step = { text: 'Getting a fresh quote…', wallet: false }
				;({ q, calls } = await afterApproval(build))
			}
			step = { text: `${verb.toLowerCase()} ${symbol}${sentApproval ? ' (2 of 2)' : ''}`, wallet: true }
			check()
			const trade: EvmCall = calls[calls.length - 1]
			sentTrade = true
			const result = await sendEvmTx(trade)
			approved = undefined
			onTraded?.({
				time: Math.floor(Date.now() / 1000),
				side: s,
				trader: account,
				tokenAmount: toHuman(s === 'buy' ? q.amountOut : amt, 18),
				// As the launchpads report trades: a buy's quote amount includes the fee; a sell's is net on runup, gross on sprout.
				quoteAmount: toHuman(s === 'buy' ? q.amountInUsed : v.launchpad === 'sprout' ? q.amountOut + q.fee : q.amountOut, v.quoteDecimals),
				txHash: result.txHash as Hex,
			})
			return result
		} catch (err) {
			if (sentApproval && !sentTrade) {
				const reason = err instanceof Error ? err.message.replace(/\.?$/, '.') : ''
				throw new Error(`Approved, but the ${verb.toLowerCase()} wasn’t sent. ${reason} Press ${verb} again to send it.`)
			}
			throw err
		} finally {
			busy = false
			step = undefined
		}
	}

	/** The trade's calls after an approval, rebuilt until the node sees the new allowance (a node can lag a block). */
	async function afterApproval<T extends { calls: EvmCall[] }>(build: () => Promise<T>): Promise<T> {
		for (let attempt = 1; ; attempt++) {
			try {
				const next = await build()
				if (next.calls.length === 1) return next
				if (attempt >= APPROVAL_CHECKS) throw new Error('The node doesn’t see the approval yet.')
			} catch (err) {
				if (attempt >= APPROVAL_CHECKS) throw err
			}
			await sleep(1_500)
		}
	}

	const traded = () => (amount = '')

	const heldUsd = $derived(coinBalance !== undefined && launch.priceUsd !== undefined ? Number(toHuman(coinBalance, 18)) * launch.priceUsd : undefined)

	const swapHref = $derived(`/swap?from=${encodeURIComponent(quoteDenom)}&to=${encodeURIComponent(launch.denom)}`)
	const site = $derived(LAUNCHPAD_NAME[launch.launchpad])
</script>

<!-- Why the coin can't be traded here: a title and one short line, then what to do instead. -->
{#snippet notice(title: string, body: string)}
	<div class="px-3 pt-2.5 pb-1">
		<p class="font-medium">{title}</p>
		<p class="text-muted-foreground mt-0.5 text-xs">{body}</p>
	</div>
{/snippet}

{#snippet siteLink()}
	<Button variant="outline" size="lg" href={launch.siteUrl} target="_blank" rel="noopener noreferrer" class="w-full">View on {site}<ArrowUpRightIcon /></Button>
{/snippet}

<Widget>
	{#if venue === undefined && !venueError}
		<!-- The form's parts at their heights: sides, the two amount tiles, the button. -->
		<div class="flex flex-col gap-1" aria-busy="true" aria-label="Loading the market">
			<span class="skeleton h-8 w-full rounded-md"></span>
			<span class="skeleton h-25 w-full rounded-md"></span>
			<span class="skeleton h-25 w-full rounded-md"></span>
			<span class="skeleton h-9 w-full rounded-md"></span>
		</div>
	{:else if venueError}
		<LoadError what="its market" error={venueError} onretry={() => venueAttempt++} />
	{:else if launch.phase === 'graduated' && launch.graduatedTo === 'choice'}
		{@render notice('Graduated to Choice', `${launch.symbol} now trades in a Choice pool.`)}
		<Button href={swapHref} size="lg" class="w-full">Swap {launch.symbol}<ArrowRightIcon /></Button>
	{:else if launch.phase === 'graduated' && launch.graduatedTo === 'choice-cosmwasm'}
		{@render notice('Graduated to an old Choice pool', 'Most old pools lack liquidity; Swap uses any route left.')}
		<Button href={swapHref} size="lg" class="w-full">Swap {launch.symbol}<ArrowRightIcon /></Button>
	{:else if launch.phase === 'presale'}
		{@render notice('Founding sale', 'Trading opens after the sale.')}
		{@render siteLink()}
	{:else if !venue}
		{@render notice('Not tradable here', `Its market wasn’t found; ${site} may list it.`)}
		{@render siteLink()}
	{:else if !venue.tradable}
		{#if launch.launchpad === 'runup'}
			{@render notice('Trading is paused', 'The market is in maintenance.')}
		{:else}
			{@render notice('Not trading on its curve', `It may be graduating; ${site} shows its status.`)}
			{@render siteLink()}
		{/if}
	{:else}
		<div class="flex items-center gap-1">
			<SideSwitch value={side} disabled={busy} onchange={choose} class="flex-1" />
			<!-- A box as tall as the switch: it ends where the tiles do. -->
			<SlippageSetting bind:bps={slippage} disabled={busy} class="tile hover:bg-foreground/[0.07] h-8 px-2.5" />
		</div>

		<AmountInput
			label={side === 'buy' ? 'You pay' : inDenom ? 'You sell' : `You sell ${launch.symbol}`}
			bind:amount
			denom={inDenom}
			decimals={inDecimals}
			balance={inBalance}
			max={inMax}
			note={keepsGas ? GAS_NOTE : undefined}
			tokenSelect={false}
			usd={inUsd}
			{presets}
			disabled={busy}
		/>
		<AmountInput
			label={outDenom ? 'You receive' : `You receive ${outSymbol}`}
			amount={quote ? fmtRaw(quote.amountOut, outDecimals, 6) : ''}
			denom={outDenom}
			decimals={outDecimals}
			usd={receiveUsd}
			loading={quoting && !quote}
			tokenSelect={false}
			readonly
		/>

		{#if quote && side === 'buy' && quote.amountInUsed < amountBase}
			<Notice tone="warning">
				This buy fills the curve: it uses {fmtRaw(quote.amountInUsed, quoteDecimals)} {quoteSymbol}{venue.launchpad === 'sprout' ? ' and refunds the rest' : ''}.
			</Notice>
		{/if}
		{#if quoteError}<p class="text-destructive px-3 py-1 text-xs leading-4">{quoteError}</p>{/if}

		{#if side === 'buy' && wallet.injectiveAddress && quoteBalance !== undefined && (short || (quoteSpendable === 0n && !amount))}
			<p class="text-muted-foreground px-3 py-1 text-xs leading-4">
				{venue.launchpad === 'runup' ? 'runup.fun coins trade in USDC.' : `This coin trades in ${quoteSymbol}.`}
				<a class="text-foreground font-medium underline-offset-2 hover:underline" href="/swap?to={encodeURIComponent(quoteDenom)}">Get {quoteSymbol}</a>
			</p>
		{/if}

		{#if cosmosOnly}
			<p class="text-muted-foreground px-3 py-1 text-xs leading-4">Meme coins trade on Injective EVM.</p>
			<Button variant="outline" size="lg" class="w-full" onclick={openWalletPicker}>Connect an EVM wallet</Button>
		{:else}
			<TxButton
				label="{side === 'buy' ? 'Buy' : 'Sell'} {launch.symbol}"
				successTitle="{side === 'buy' ? 'Bought' : 'Sold'} {launch.symbol}"
				disabled={!!problem}
				disabledReason={problem}
				{run}
				onSuccess={traded}
				variant={side === 'buy' ? 'long' : 'short'}
			/>
			{#if step}
				<p class="text-muted-foreground px-3 pt-1.5 pb-1 text-center text-xs leading-4 tabular-nums" aria-live="polite">{step.wallet ? 'Confirm in your wallet: ' : ''}{step.text}</p>
			{:else if approvedHere}
				<p class="text-muted-foreground px-3 pt-1.5 pb-1 text-center text-xs leading-4">Approved. Press {side === 'buy' ? 'Buy' : 'Sell'} to send the trade.</p>
			{:else if needsApprove && !problem}
				<p class="text-muted-foreground px-3 pt-1.5 pb-1 text-center text-xs leading-4">Two transactions: approve {side === 'buy' ? quoteSymbol : launch.symbol}, then {side}.</p>
			{/if}
		{/if}

		{#if amountBase > 0n}
			<dl class="rows px-3 py-2">
				<div>
					<dt>Min received</dt>
					<dd class="truncate">{minOut !== undefined ? `${fmtRaw(minOut, outDecimals)} ${outSymbol}` : '–'}</dd>
				</div>
				<div>
					<dt>Fee</dt>
					<dd class="truncate">{quote ? `${fmtRaw(quote.fee, quoteDecimals)} ${quoteSymbol}` : '–'} <span class="text-muted-foreground">({fmtPct(venue.tradeFeeBps / 10_000, venue.tradeFeeBps % 100 ? 2 : 0)})</span></dd>
				</div>
			</dl>
		{/if}
	{/if}
</Widget>

{#if coinBalance !== undefined && coinBalance > 0n}
	<Card title="Your position" bodyClass="p-0">
		<dl class="rows px-3 py-2">
			<div>
				<dt>Amount</dt>
				<dd class="truncate tabular-nums" title={toHuman(coinBalance, 18)}>{fmtAmount(toHuman(coinBalance, 18), 2)} <bdi>{launch.symbol}</bdi></dd>
			</div>
			{#if heldUsd !== undefined}
				<div>
					<dt>Worth</dt>
					<dd class="tabular-nums">{fmtUsd(heldUsd)}</dd>
				</div>
			{/if}
		</dl>
	</Card>
{/if}
