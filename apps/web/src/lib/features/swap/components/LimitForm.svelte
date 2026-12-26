<script lang="ts">
	import { typedAmount } from '$lib/amount-field'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import FlipSeam from '$lib/components/FlipSeam.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtPct, fmtRaw, toBase } from '$lib/format'
	import { fetchBook, type Book } from '$lib/features/trade/book'
	import type { Market } from '$lib/features/trade/markets'
	import { BigNumber, big, parseDecimal, plain, tickDecimals, toTick } from '$lib/features/trade/math'
	import { orderMsg } from '$lib/features/trade/orders'
	import { poll, withTimeout } from '$lib/poll'
	import { INJ_DENOM, USDC_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { normalizeDenom } from '../forms'
	import { planLimit } from '../limit'
	import { effectiveTakerFee, feeParams, spotMarketFor, spotPairs } from '../spot'

	// The swap page's Limit tab: a limit order (MsgCreateSpotLimitOrder) on the pair's Helix spot market. Same tokens and
	// amount as the Market tab (bound to the page, so switching tabs keeps them), but the pickers offer only pairs with a
	// spot market, and a pair without one moves to one that has it. The side follows from the tokens. The price starts at
	// the best opposite price, with presets away from it, and how far it is from the market shows under it; the order's
	// other details are listed under the button. Its tiles go in the swap form's Widget, under the Market | Limit line: the
	// sell tile, the price ("When 1 INJ is worth"), then what you receive. Loaded with import() by SwapForm.
	// Props: bind:fromDenom, bind:toDenom, bind:amount, bind:signing (true while the order is in the wallet: the page
	// locks its tabs), onplaced() (an order was placed: reload the orders).
	interface Props {
		fromDenom: string
		toDenom: string
		amount: string
		signing: boolean
		onplaced: () => void
	}
	let { fromDenom = $bindable(), toDenom = $bindable(), amount = $bindable(), signing = $bindable(), onplaced }: Props = $props()

	const BOOK_MS = 10_000
	const MARKET_TIMEOUT_MS = 15_000

	const tokenFor = (denom: string): Token => tokens.byDenom[denom] ?? tokenOf(denom)
	const from = $derived(tokenFor(fromDenom))
	const to = $derived(tokenFor(toDenom))
	const amountIn = $derived(toBase(amount, from.decimals) ?? 0n)

	// --- Which pairs have a market: the pickers offer only those ---

	let pairs = $state.raw<Map<string, Set<string>>>()
	const partners = (denom: string) => pairs?.get(normalizeDenom(denom))
	// Until the markets are in, the pickers offer everything (the button says the market is loading).
	const sellable = (t: Token) => !pairs || !!partners(t.denom)
	const receivable = (t: Token) => !pairs || !!partners(fromDenom)?.has(normalizeDenom(t.denom))

	// Verified tokens first (some unverified ones share a stable's symbol), then the main quotes, USDC first.
	const FIRST = ['USDC', 'USDT', 'INJ']
	function bestPartner(denoms: Set<string>): string {
		const score = (t: Token) => {
			const i = FIRST.indexOf(t.symbol)
			return (t.verified ? 0 : FIRST.length + 1) + (i >= 0 ? i : FIRST.length)
		}
		return [...denoms].map(tokenFor).sort((a, b) => score(a) - score(b) || a.symbol.localeCompare(b.symbol))[0]!.denom
	}

	// A pair without a market (brought from the Market tab or a link, or after picking a new token to sell) moves to the
	// nearest one that has a market: a new token to receive, else a new token to sell, else INJ/USDC.
	$effect(() => {
		if (!pairs) return
		const fromPartners = partners(fromDenom)
		if (fromPartners?.has(normalizeDenom(toDenom))) return
		const toPartners = partners(toDenom)
		if (fromPartners) toDenom = bestPartner(fromPartners)
		else if (toPartners) fromDenom = bestPartner(toPartners)
		else [fromDenom, toDenom] = ['inj', USDC_DENOM]
	})

	// --- The pair's market (undefined while loading, null when there is none), its taker fee and its book ---

	let market = $state.raw<Market | null>()
	let marketError = $state(false)
	let takerFee = $state.raw<BigNumber>()
	/** Bumped by Retry: loads the market again. */
	let attempt = $state(0)
	const pair = $derived([fromDenom, toDenom].sort().join('|'))
	$effect(() => {
		const [a, b] = pair.split('|') as [string, string]
		void attempt
		market = undefined
		marketError = false
		takerFee = undefined
		let live = true
		// The markets and the fee split are asked together; a hung request ends in the error line, not a skeleton.
		withTimeout(
			Promise.all([spotMarketFor(a, b), spotPairs(), feeParams()]).then(async ([m, all]) => ({ m, all, fee: m ? await effectiveTakerFee(m) : undefined })),
			MARKET_TIMEOUT_MS,
		).then(
			({ m, all, fee }) => {
				if (!live) return
				pairs = all
				market = m ?? null
				takerFee = fee
			},
			() => {
				if (live) marketError = true
			},
		)
		return () => {
			live = false
		}
	})

	let book = $state.raw<Book>()
	$effect(() => {
		const m = market
		book = undefined
		if (!m) return
		return poll(async () => {
			const b = await withTimeout(fetchBook(m), BOOK_MS)
			if (market?.id === m.id) book = b
		}, BOOK_MS)
	})

	const isSell = $derived(!!market?.baseDenom && normalizeDenom(market.baseDenom) === normalizeDenom(from.denom))
	const base = $derived(isSell ? from : to)
	const quote = $derived(isSell ? to : from)
	// The market converts with its own decimals: a token list that disagrees would make every amount wrong.
	const mismatch = $derived(!!market && (base.decimals !== market.baseDecimals || quote.decimals !== market.quoteDecimals))
	const bestBid = $derived(book?.bids[0]?.price)
	const bestAsk = $derived(book?.asks[0]?.price)
	/** The "Market" preset: the best price the other side offers now. */
	const marketPrice = $derived(isSell ? bestBid : bestAsk)

	// --- Price ---

	let price = $state('')
	// A new market or side starts from the market price once the book is in (once: a cleared field stays cleared).
	let filledFor = ''
	$effect(() => {
		const side = market ? `${market.id}|${isSell}` : ''
		if (side !== filledFor) {
			if (!marketPrice) {
				price = ''
				return
			}
			filledFor = side
			price = plain(marketPrice)
		}
	})

	const PRESETS = [0, 1, 5, 10]
	/** A preset's price: the market price moved away from the book by `pct`, on the tick. */
	function presetPrice(pct: number): BigNumber | undefined {
		if (!market || !marketPrice) return undefined
		if (pct === 0) return marketPrice
		const factor = big(100 + (isSell ? pct : -pct)).div(100)
		const value = toTick(marketPrice.times(factor), market.priceTick, isSell ? 'up' : 'down')
		return value.gt(0) ? value : undefined
	}
	const presetLabel = (pct: number) => (pct === 0 ? 'Market' : `${isSell ? '+' : '−'}${pct}%`)
	const priceValue = $derived(parseDecimal(price))
	const isPreset = (pct: number) => {
		const value = presetPrice(pct)
		return !!value && !!priceValue && value.eq(priceValue)
	}

	// --- Balances and the plan ---

	const payBalance = $derived(knownBalance(from.denom))
	const payMax = $derived(spendable(from.denom, payBalance))
	const receiveBalance = $derived(knownBalance(to.denom))

	const plan = $derived(
		market && takerFee && !mismatch
			? planLimit({ market, fromDenom: from.denom, amountIn, price: priceValue, bestBid, bestAsk, available: payMax, takerFee })
			: undefined,
	)

	const blocked = $derived.by((): { label: string; detail?: string } | undefined => {
		if (fromDenom === toDenom) return { label: 'Pick two different tokens' }
		if (marketError) return { label: 'Market unavailable' }
		if (market === null) return { label: 'No spot market', detail: `Limit orders need a Helix spot market, and ${from.symbol}/${to.symbol} has none.` }
		if (market === undefined || !takerFee) return { label: 'Loading market…' }
		if (mismatch) return { label: 'Unsupported pair', detail: `The token list and ${market.ticker} disagree on decimals, so amounts can’t be converted safely.` }
		return plan?.problem
	})

	const receiveText = $derived(plan && plan.receive > 0n ? fmtRaw(plan.receive, to.decimals, 6) : '')
	const usd = (t: Token, raw: bigint) => (raw > 0n ? usdValue(t.denom, raw) : undefined)

	// --- How far the price is from the market (under the price), and the rows under the button ---

	// Some markets charge 0.0001 %: three digits would print that as 0.000 %.
	const feePct = (r: BigNumber) => fmtPct(r.abs().toNumber(), !r.isZero() && r.abs().lt(0.0001) ? 4 : 3)
	/** How far the price is from the market price, in the trader's favour or not. */
	const distance = $derived.by(() => {
		if (!priceValue?.gt(0) || !marketPrice?.gt(0)) return undefined
		const d = priceValue.minus(marketPrice).div(marketPrice).toNumber()
		if (Math.abs(d) < 0.00005) return 'At market'
		return `${fmtPct(Math.abs(d))} ${d > 0 ? 'above' : 'below'} market`
	})
	const fee = $derived.by(() => {
		if (!market || !takerFee || !plan) return undefined
		if (plan.crosses) return `${feePct(takerFee)} taker`
		const maker = market.makerFeeRate
		return maker.lt(0) ? `${feePct(maker)} rebate` : `${feePct(maker)} maker`
	})
	const details = $derived(!!plan && amountIn > 0n && !!priceValue?.gt(0))

	function run() {
		const m = market
		const address = wallet.injectiveAddress
		if (!m || !plan || !priceValue || !address) return Promise.reject(new Error('The order isn’t ready yet.'))
		// Built from what the screen shows now; the form is locked until the wallet answers, so it can't change under it.
		const msg = orderMsg(m, { address, isBuy: plan.isBuy, type: 'limit', price: priceValue, quantity: plan.quantity })
		signing = true
		return broadcast(msg).finally(() => (signing = false))
	}

	function onSuccess() {
		amount = ''
		onplaced()
	}

	function flip() {
		;[fromDenom, toDenom] = [toDenom, fromDenom]
	}

	const quiet = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm tabular-nums outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50'
</script>

<AmountInput
	label="You sell"
	bind:amount
	bind:denom={fromDenom}
	decimals={from.decimals}
	balance={payBalance}
	max={payMax}
	note={from.denom === INJ_DENOM ? GAS_NOTE : undefined}
	usd={usd(from, amountIn)}
	presets={['25%', '50%', '75%', 'Max']}
	disabled={signing}
	tokenProps={{ exclude: toDenom, filter: sellable, label: 'Select the token to sell' }}
/>
<FlipSeam onclick={flip} disabled={signing} />
{#if market}
	<!-- The price: label and presets, the number and its unit, then how far it is from the market. Its edge shows the focus. -->
	<div class="tile has-[input:focus]:inset-ring-ring @container p-3 inset-ring inset-ring-transparent transition-shadow">
		<div class="flex h-4 items-center justify-between gap-3 text-xs">
			<span class="text-muted-foreground truncate">When 1 {base.symbol} is worth</span>
			<div class="flex shrink-0 gap-3">
				{#each PRESETS as pct (pct)}
					<button
						type="button"
						class={[quiet, isPreset(pct) && 'text-foreground', pct === PRESETS.at(-1) && '@max-[22rem]:hidden']}
						disabled={signing || !presetPrice(pct)}
						onclick={() => {
							const value = presetPrice(pct)
							if (value) price = plain(value)
						}}
					>
						{presetLabel(pct)}
					</button>
				{/each}
			</div>
		</div>
		<label class="mt-1.5 flex h-8 items-center gap-3">
			<input
				class="placeholder:text-muted-foreground/50 h-8 w-full min-w-0 flex-1 bg-transparent text-2xl tracking-[-0.02em] tabular-nums outline-none disabled:opacity-60"
				inputmode="decimal"
				autocomplete="off"
				placeholder="0"
				aria-label="Limit price in {quote.symbol} per {base.symbol}"
				value={price}
				oninput={(event) => (price = typedAmount(event, market ? tickDecimals(market.priceTick) : 18, price))}
				disabled={signing}
			/>
			<span class="shrink-0 font-medium">{quote.symbol}</span>
		</label>
		<p class="text-muted-foreground mt-1.5 min-h-4 text-xs leading-4 tabular-nums">{distance ?? ''}</p>
	</div>
{:else if market === undefined && !marketError && fromDenom !== toDenom}
	<!-- The price tile, same height, while the market loads. -->
	<div class="tile p-3" aria-busy="true" aria-label="Loading market">
		<span class="flex h-4 items-center"><span class="skeleton h-3 w-20 rounded"></span></span>
		<span class="mt-1.5 flex h-8 items-center"><span class="skeleton h-6 w-24 rounded-md"></span></span>
		<span class="mt-1.5 flex h-4 items-center"><span class="skeleton h-3 w-16 rounded"></span></span>
	</div>
{/if}

<AmountInput
	label="You receive"
	readonly
	amount={receiveText}
	bind:denom={toDenom}
	decimals={to.decimals}
	balance={receiveBalance}
	usd={plan ? usd(to, plan.receive) : undefined}
	disabled={signing}
	tokenProps={{ exclude: fromDenom, filter: receivable, label: 'Select the token to receive' }}
/>

{#if marketError}
	<LoadError what="the Helix markets" onretry={() => attempt++} />
{:else if blocked?.detail}
	<Notice tone="warning">{blocked.detail}</Notice>
{:else if plan?.crosses && !blocked}
	<Notice>This price is already on offer: your order fills at once, and what’s left of it waits.</Notice>
{/if}

<TxButton label="Place order" {run} disabled={blocked !== undefined} disabledReason={blocked?.label} busyLabel="Placing order…" successTitle="Order placed" {onSuccess} />

{#if details && plan}
	<dl class="rows px-3 py-2.5">
		{#if fee}<div><dt>Fee</dt><dd>{fee}</dd></div>{/if}
		<div><dt>Locked</dt><dd>{fmtRaw(plan.locks, from.decimals)} {from.symbol}</dd></div>
		<div><dt>Stays open</dt><dd>Until filled or cancelled</dd></div>
	</dl>
{/if}
