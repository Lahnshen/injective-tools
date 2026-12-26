<script lang="ts">
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import ChevronUpIcon from '$lib/icons/arrow-up-s-line.svelte'
	import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/svelte/slider'
	import { untrack } from 'svelte'
	import { typedAmount } from '$lib/amount-field'
	import Check from '$lib/components/Check.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import SideSwitch from '$lib/components/SideSwitch.svelte'
	import SlippageSetting from '$lib/components/SlippageSetting.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtAmount, fmtPrice, fmtQuote, fmtRaw, short } from '$lib/format'
	import EnableDialog from '$lib/features/rfq/components/EnableDialog.svelte'
	import { num, str } from '$lib/features/rfq/decimal'
	import { desk, gasEnough } from '$lib/features/rfq/desk.svelte'
	import type { Pricing } from '$lib/features/rfq/pricing.svelte'
	import type { Fill } from '$lib/features/rfq/quote'
	import { describeFailure } from '$lib/features/rfq/status'
	import { fetchBook, type Book } from '$lib/features/trade/book'
	import { BigNumber, big, liquidationAfter, parseDecimal, plain, tickDecimals, toTick, ZERO } from '$lib/features/trade/math'
	import type { Position } from '$lib/features/trade/positions'
	import { withTimeout } from '$lib/poll'
	import { INJ_DECIMALS, INJ_DENOM, txUrl } from '$lib/injective/config'
	import { toastFailure } from '$lib/injective/failure'
	import { GAS_NOTE, GAS_RESERVE, spendable } from '$lib/injective/gas'
	import { UserRejected } from '$lib/injective/tx'
	import { balances, knownBalance } from '$lib/stores/balances.svelte'
	import { toast } from '$lib/stores/toasts.svelte'
	import { connected, openWalletPicker, wallet } from '$lib/wallet/wallet.svelte'
	import type { PerpMarket } from '../markets'
	import { bookFill, fromDec, placeOrder, preview, routeFor, sizeText, tierPrice, toDec, type Direction, type Route, type Ticket } from '../route'
	import LeverageButton, { storedLeverage, storeLeverage } from './LeverageButton.svelte'

	// The order form of the terminal: margin mode and leverage, Market | Limit, Long | Short, the limit price (with Mid and a
	// tick's stepper), the size (in the base or the quote, with a slider over what the balance allows), Reduce only when
	// there's a position here, the button in its side's colour, then what the order would cost (once there's a size).
	// Orders go through RFQ on markets TrueCurrent quotes (route.ts) with the one-click session; when the session is off, a
	// text link under the button sends this one order to the orderbook instead (the wallet signs it). An RFQ market order no
	// maker quotes offers the orderbook, never on its own.
	// Props: market, pricing? (TrueCurrent's live prices for it), mark? (the chain's mark price), position? (the default
	// subaccount's position here), book? (the page reads it while `wantsBook`), bind:wantsBook, pick? (a price clicked in the
	// book: the form turns to Limit at it), rfqFailed? (TrueCurrent's market list didn't load), priceError? (its price
	// stream's), bind:slippageBps, ontraded() (after an order: refresh the account), onretry() (load the market list
	// again), onprotect?(position) (open take profit / stop loss for it).
	interface Props {
		market: PerpMarket
		pricing: Pricing | undefined
		mark: BigNumber | undefined
		position: Position | undefined
		book: Book | undefined
		wantsBook: boolean
		pick?: { price: BigNumber }
		rfqFailed?: boolean
		priceError?: string
		slippageBps: number
		ontraded: () => void
		onretry: () => void
		onprotect?: (p: Position) => void
	}
	let {
		market,
		pricing,
		mark,
		position,
		book,
		wantsBook = $bindable(false),
		pick,
		rfqFailed = false,
		priceError = '',
		slippageBps = $bindable(),
		ontraded,
		onretry,
		onprotect,
	}: Props = $props()

	type Status =
		| { kind: 'idle' }
		| { kind: 'filled'; fill: Fill; requested: string; txHash: string; rested: boolean; limit?: BigNumber }
		| { kind: 'placed'; text: string }
		| { kind: 'error'; message: string; raw?: string; hint?: string; txHash?: string }

	let type = $state<'market' | 'limit'>('market')
	let side = $state<Direction>('long')
	let unit = $state<'base' | 'usd'>('base')
	let size = $state('')
	/** The size was set to 100% of the position being reduced: all of it, whatever a size in USD comes to meanwhile. */
	let whole = $state(false)
	let limitText = $state('')
	let reduceOnly = $state(false)
	let leverage = $state(1)
	/** This one order goes to the orderbook, though the market is quoted by RFQ. */
	let forceBook = $state(false)
	/** What the order is doing now (RFQ steps, or the wallet), undefined while idle. */
	let working = $state<string>()
	let status = $state<Status>({ kind: 'idle' })
	/** An RFQ market order no maker quoted: the orderbook, offered with its estimated price. */
	let offer = $state<{ ticket: Ticket; estimate?: { average: BigNumber; filled: boolean }; loading: boolean }>()
	let enableOpen = $state(false)

	// Another market starts a fresh order, at the leverage last used on it.
	$effect.pre(() => {
		const { id, maxLeverage } = market
		untrack(() => {
			leverage = storedLeverage(id, maxLeverage)
			size = limitText = ''
			reduceOnly = forceBook = whole = false
			status = { kind: 'idle' }
			offer = undefined
		})
	})
	// Changing the order clears the last result and offer (not the size cleared after a trade: its result stays).
	let keepResult = false
	$effect.pre(() => {
		void [side, size, type, limitText, reduceOnly]
		untrack(() => {
			if (working || keepResult) return void (keepResult = false)
			if (status.kind !== 'idle') status = { kind: 'idle' }
			offer = undefined
		})
	})
	// A level clicked in the book: a limit order at its price.
	$effect.pre(() => {
		const p = pick?.price
		if (!p) return
		untrack(() => {
			type = 'limit'
			limitText = plain(p)
		})
	})

	const isLong = $derived(side === 'long')
	const tick = $derived(market.quantityTick)
	const limit = $derived.by(() => {
		if (type !== 'limit') return undefined
		const p = parseDecimal(limitText)
		// Off the tick, a price rounds toward the user: down for a long, up for a short.
		return p?.gt(0) ? toTick(p, market.priceTick, isLong ? 'down' : 'up') : undefined
	})
	const rfqMark = $derived(pricing ? fromDec(pricing.mark) : undefined)
	const route = $derived<Route>(routeFor(market, { forceBook, limit, mark: rfqMark ?? mark }))

	// The page reads the orderbook only while orders go there.
	$effect(() => {
		wantsBook = route === 'book'
	})
	const shownBook = $derived(book?.marketId === market.id ? book : undefined)

	// --- The size: typed in the base or in the quote, valued at the price this order should get ---
	const typed = $derived(parseDecimal(size))
	const refPrice = $derived.by((): BigNumber | undefined => {
		if (limit) return limit
		if (route === 'rfq') {
			const m = pricing?.mark ?? (mark && toDec(mark))
			if (!m) return undefined
			const usd = (typed?.toNumber() ?? 0) * (unit === 'usd' ? 1 : num(m))
			return fromDec(tierPrice(pricing, usd, side) ?? m)
		}
		return (isLong ? shownBook?.asks[0] : shownBook?.bids[0])?.price ?? mark
	})
	const quantity = $derived.by(() => {
		if (!typed) return undefined
		if (whole && reduceOnly && position) return position.quantity
		if (unit === 'base') return toTick(typed, tick)
		return refPrice?.gt(0) ? toTick(typed.div(refPrice), tick) : undefined
	})

	// --- Position and balance ---
	// Reduce only shrinks the position: the order takes the other side.
	$effect.pre(() => {
		if (!position) reduceOnly = false
		else if (reduceOnly && position.isLong === isLong) reduceOnly = false
		if (!reduceOnly) whole = false
	})
	function setReduceOnly(on: boolean) {
		reduceOnly = on
		if (on && position) side = position.isLong ? 'short' : 'long'
	}
	/** What the wallet can put in; undefined without a wallet and while its balances aren't known. */
	const quoteBalance = $derived(spendable(market.quoteDenom, knownBalance(market.quoteDenom)))
	const available = $derived(big((quoteBalance ?? 0n).toString()).shiftedBy(-market.quoteDecimals))
	const inj = $derived(knownBalance(INJ_DENOM))

	// --- What the order would cost ---
	const ticketFor = (q: BigNumber): Ticket => ({ market, direction: side, type, quantity: q, limit, leverage, slippageBps, reduceOnly })
	const data = $derived({ pricing, mark, book: shownBook })
	const ticket = $derived(quantity?.gt(0) ? ticketFor(quantity) : undefined)
	const result = $derived(ticket ? preview(ticket, route, data) : undefined)
	const ok = $derived(result && !('error' in result) ? result : undefined)
	const liquidation = $derived(ok && quantity && !reduceOnly ? liquidationAfter({ isLong, price: ok.price, quantity, margin: ok.margin }, position, market.maintenanceMarginRatio) : undefined)

	/** The largest size the balance allows at this leverage (margin and fee included), or the position when reducing. */
	const maxQuantity = $derived.by((): BigNumber | undefined => {
		if (reduceOnly) return position?.quantity
		if (!refPrice?.gt(0) || !available.gt(0)) return undefined
		let q = toTick(available.times(leverage).div(refPrice), tick)
		// The margin can be more than value ÷ leverage (the exchange's checks against the mark) and the fee comes on top:
		// scale down until it fits.
		for (let i = 0; i < 4 && q.gt(0); i++) {
			const p = preview(ticketFor(q), route, data)
			// Under the market's minimum it's still the most there is; without a price nothing is known.
			if ('error' in p) return p.error.startsWith('Minimum') ? q : undefined
			if (p.cost.lte(available)) return q
			q = toTick(q.times(available).div(p.cost), tick).minus(i === 3 ? tick : 0)
		}
		return BigNumber.max(q, ZERO)
	})
	const pct = $derived(maxQuantity?.gt(0) && quantity ? Math.min(100, quantity.div(maxQuantity).times(100).toNumber()) : 0)

	function sizeOf(q: BigNumber): string {
		if (!q.gt(0)) return ''
		if (unit === 'base') return plain(q)
		return refPrice ? plain(q.times(refPrice).decimalPlaces(2, BigNumber.ROUND_DOWN)) : ''
	}
	function setPct(p: number) {
		if (!maxQuantity) return
		whole = reduceOnly && p >= 100
		size = sizeOf(toTick(maxQuantity.times(Math.max(0, Math.min(100, p))).div(100), tick))
	}
	function setUnit(next: 'base' | 'usd') {
		if (next === unit) return
		const q = quantity
		unit = next
		size = q ? sizeOf(q) : ''
	}

	// The % box follows the slider and the size, except while it's being typed in.
	let pctText = $state('0')
	let pctFocused = $state(false)
	$effect(() => {
		const shown = String(Math.round(pct))
		if (!pctFocused) pctText = shown
	})

	/** The middle of the market, for the limit price's "Mid": RFQ's smallest tier (or its mark), or the book's best bid and ask. */
	const mid = $derived.by((): BigNumber | undefined => {
		if (market.rfq && !forceBook) {
			const t = pricing?.tiers[0]
			if (t) return fromDec((t.bid + t.ask) / 2n)
			if (rfqMark) return rfqMark
		}
		const ask = shownBook?.asks[0]?.price
		const bid = shownBook?.bids[0]?.price
		return ask && bid ? ask.plus(bid).div(2) : (ask ?? bid ?? mark)
	})
	const toMid = () => mid && (limitText = plain(toTick(mid, market.priceTick, isLong ? 'down' : 'up')))
	/** The limit price a tick up or down (from the middle of the market when there's none yet). */
	function nudge(by: 1 | -1) {
		const from = limit ?? (mid && toTick(mid, market.priceTick))
		if (!from) return
		const next = from.plus(market.priceTick.times(by))
		if (next.gt(0)) limitText = plain(next)
	}

	// --- Why it can't be sent, and the button ---
	const problem = $derived.by((): string | undefined => {
		if (type === 'limit' && !limit) return 'Enter a price'
		if (!typed?.gt(0)) return 'Enter an amount'
		if (!quantity) return 'Loading the price…'
		if (!quantity.gt(0)) return `Minimum size is ${plain(tick)} ${market.baseSymbol}`
		if (reduceOnly && position && quantity.gt(position.quantity)) return 'More than your position'
		if (result && 'error' in result) return result.error
		if (ok && quoteBalance !== undefined && ok.cost.gt(available)) return `Not enough ${market.quoteSymbol}`
	})
	const sessionReady = $derived(!!desk.session && gasEnough())
	const needsSession = $derived(route === 'rfq' && connected() && !desk.checking && !sessionReady)
	const action = $derived(`${isLong ? 'Long' : 'Short'} ${quantity ? plain(quantity) : ''} ${market.baseSymbol}`)

	async function submit() {
		if (!connected()) return openWalletPicker()
		if (needsSession) return void (enableOpen = true)
		if (!ticket || problem || working || (route === 'rfq' && desk.checking)) return
		await send(ticket, route)
	}

	async function send(t: Ticket, r: Route) {
		const address = wallet.injectiveAddress
		if (!address) return
		status = { kind: 'idle' }
		offer = undefined
		working = r === 'rfq' ? 'Requesting quotes…' : 'Preparing the order…'
		const title = `${t.direction === 'long' ? 'Long' : 'Short'} ${t.market.baseSymbol}`
		// The market or the account can change while the order runs: its result then goes to a toast only, never onto
		// another market's form.
		const here = () => market.id === t.market.id && wallet.injectiveAddress === address
		try {
			const placed = await placeOrder(t, { address, route: r, pricing, mark, onProgress: (text) => (working = text) })
			if (placed.kind === 'no-quotes') {
				if (!here()) return void toast({ kind: 'error', title: `${title}: no maker quoted`, body: 'Nothing was traded.' })
				offer = { ticket: t, loading: true }
				void estimateOnBook(t)
				return
			}
			if (placed.kind === 'filled') {
				if (here()) status = { kind: 'filled', fill: placed.fill, requested: placed.requested, txHash: placed.txHash, rested: placed.rested, limit: t.limit }
				toast({ kind: 'success', title: `${title} filled`, body: `${str(placed.fill.quantity)} ${t.market.baseSymbol} through RFQ`, href: txUrl(placed.txHash) })
			} else {
				if (here())
					status = {
						kind: 'placed',
						text: placed.noQuotes ? `No maker filled it now: it rests on the orderbook at ${fmtPrice(t.limit?.toNumber())}.` : t.type === 'limit' ? 'Placed on the orderbook.' : 'Sent to the orderbook.',
					}
				toast({ kind: 'success', title: 'Order placed', body: `${title}, ${sizeText(t)}, on the orderbook`, href: txUrl(placed.txHash) })
			}
			if (here()) {
				keepResult = size !== ''
				size = ''
				forceBook = false
			}
			ontraded()
		} catch (err) {
			if (err instanceof UserRejected) return
			if (here()) status = { kind: 'error', ...describeFailure(err) }
			else toastFailure(title, err)
		} finally {
			working = undefined
		}
	}

	async function estimateOnBook(t: Ticket) {
		try {
			const fill = bookFill(await withTimeout(fetchBook(t.market), 10_000), t)
			if (offer?.ticket === t) offer = { ticket: t, estimate: fill && { average: fill.average, filled: fill.filled }, loading: false }
		} catch {
			if (offer?.ticket === t) offer = { ticket: t, loading: false }
		}
	}

	/** A cost (margin, fee) for display, rounded up: what's shown is never less than what's taken. */
	function cost(value: BigNumber): string {
		const up = value.gte('0.01') ? value.decimalPlaces(2, BigNumber.ROUND_UP) : value.precision(2, BigNumber.ROUND_UP)
		return `${fmtAmount(up.toNumber(), 8)} ${market.quoteSymbol}`
	}

	/** Who fills the order, for the InfoTip at Price. */
	const routeNote = $derived(
		route === 'rfq'
			? type === 'limit'
				? 'TrueCurrent’s market makers fill what they can at your price or better; the rest rests on the orderbook.'
				: 'TrueCurrent’s market makers quote and fill it. If none quotes, you can send it to the orderbook instead.'
			: market.rfq && limit && !forceBook
				? 'Injective’s orderbook: this price is too far from the market for TrueCurrent’s makers. Your wallet signs it.'
				: 'Injective’s orderbook. Your wallet signs it.',
	)

	const busy = $derived(!!working)
	const field = 'field h-8 gap-2 px-2.5'
	const input = 'placeholder:text-muted-foreground/50 min-w-0 flex-1 bg-transparent text-right text-[13px] tabular-nums outline-none disabled:opacity-60'
	const quiet = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm text-xs outline-none transition-colors duration-100 focus-visible:ring-2'
	const link = 'text-muted-foreground hover:text-foreground text-xs underline-offset-2 transition-colors hover:underline'
</script>

{#snippet line(label: string, value: string, tone?: 'warning', tip?: string)}
	<div>
		<dt>{label}{#if tip}<InfoTip text={tip} label="Who fills it" />{/if}</dt>
		<dd class={['truncate', tone === 'warning' && 'text-warning']}>{value}</dd>
	</div>
{/snippet}

<section class="flex min-w-0 flex-col" aria-label="Place an order">
	<!-- Margin mode and leverage, on the market bar's line. The order types under it are on the line of the book's tabs. -->
	<div class="grid h-[45px] shrink-0 grid-cols-2 items-center gap-1 border-b px-3">
		<div class="bg-foreground/[0.05] flex h-7 items-center justify-center gap-1 rounded-sm text-xs font-medium">
			Isolated<InfoTip text="Each position has its own margin, taken from your {market.quoteSymbol}: a loss can't reach past it. Injective's perps offer no other mode." label="About isolated margin" />
		</div>
		<LeverageButton bind:value={leverage} max={market.maxLeverage} disabled={reduceOnly || busy} onchange={(v) => storeLeverage(market.id, v)} class="w-full" />
	</div>

	<div class="h-9 shrink-0 border-b px-3">
		<SegmentedTabs
			bind:value={type}
			label="Order type"
			size="text"
			disabled={busy}
			options={[
				{ value: 'market', label: 'Market' },
				{ value: 'limit', label: 'Limit' },
			]}
		/>
	</div>

	<div class="flex flex-col gap-3 p-3">
		<SideSwitch value={isLong ? 'buy' : 'sell'} labels={['Long', 'Short']} disabled={busy} onchange={(v) => (side = v === 'buy' ? 'long' : 'short')} />

		{#if type === 'limit'}
			<div class={field}>
				<span class="text-muted-foreground shrink-0 text-xs">Price</span>
				<input
					class={input}
					inputmode="decimal"
					autocomplete="off"
					placeholder="0"
					aria-label="Limit price in {market.quoteSymbol}"
					value={limitText}
					disabled={busy}
					oninput={(event) => (limitText = typedAmount(event, tickDecimals(market.priceTick), limitText))}
					onkeydown={(event) => {
						if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
						event.preventDefault()
						nudge(event.key === 'ArrowUp' ? 1 : -1)
					}}
				/>
				{#if mid}<button type="button" class={quiet} title="The middle of the market: {fmtPrice(mid.toNumber())}" disabled={busy} onclick={toMid}>Mid</button>{/if}
				<span class="-mr-1 flex shrink-0 flex-col">
					<button type="button" class="text-muted-foreground hover:text-foreground h-3.5 leading-none" aria-label="A tick up" tabindex="-1" disabled={busy} onclick={() => nudge(1)}><ChevronUpIcon class="size-3.5" aria-hidden="true" /></button>
					<button type="button" class="text-muted-foreground hover:text-foreground h-3.5 leading-none" aria-label="A tick down" tabindex="-1" disabled={busy} onclick={() => nudge(-1)}><ChevronDownIcon class="size-3.5" aria-hidden="true" /></button>
				</span>
			</div>
		{/if}

		<div class="flex flex-col gap-1.5">
			{#if connected()}
				<div class="flex h-4 items-center justify-between gap-3 text-xs">
					<span class="text-muted-foreground">Available</span>
					{#if quoteBalance === undefined}
						{#if balances.error}<span class="text-muted-foreground">–</span>{:else}<span class="skeleton h-3 w-20 rounded-sm"></span>{/if}
					{:else if quoteBalance === 0n}
						<a class="underline-offset-2 hover:underline" href="/swap?to={encodeURIComponent(market.quoteDenom)}">Get {market.quoteSymbol}</a>
					{:else}
						<span class="tabular-nums" title="{plain(available)} {market.quoteSymbol}">{fmtQuote(available.toNumber())} {market.quoteSymbol}</span>
					{/if}
				</div>
			{/if}
			<div class={field}>
				<span class="text-muted-foreground shrink-0 text-xs">Size</span>
				<input
					class={input}
					inputmode="decimal"
					autocomplete="off"
					placeholder="0"
					aria-label="Size in {unit === 'base' ? market.baseSymbol : market.quoteSymbol}"
					value={size}
					disabled={busy}
					oninput={(event) => {
						size = typedAmount(event, unit === 'base' ? tickDecimals(tick) : 2, size)
						whole = false
					}}
				/>
				<span class="bg-foreground/[0.05] -mr-1 flex shrink-0 rounded-sm p-px text-[11px]" role="group" aria-label="Size in">
					{#each [{ value: 'base', label: market.baseSymbol }, { value: 'usd', label: market.quoteSymbol }] as const as u (u.value)}
						<button
							type="button"
							class={['h-5 rounded-[1px] px-1.5 transition-colors duration-100', unit === u.value ? 'raised text-foreground' : 'text-muted-foreground hover:text-foreground']}
							aria-pressed={unit === u.value}
							onclick={() => setUnit(u.value)}
						>
							{u.label}
						</button>
					{/each}
				</span>
			</div>
			<div class="flex items-center gap-3">
				<div class="relative min-w-0 flex-1">
					<Slider
						value={Math.round(pct)}
						min={0}
						max={100}
						step={1}
						disabled={!maxQuantity?.gt(0) || busy}
						onValueChange={(next) => setPct(Array.isArray(next) ? next[0]! : next)}
						class="mx-[7px] min-w-0 gap-0"
					>
						<SliderControl class="h-5">
							<SliderTrack class="bg-foreground/15 h-1 rounded-[1px]">
								<SliderIndicator class="bg-foreground/70" />
								{#each [0, 25, 50, 75, 100] as at (at)}
									<span class={['pointer-events-none absolute top-1/2 size-1.5 -translate-1/2 rounded-full border', pct >= at ? 'bg-foreground/70 border-foreground/70' : 'bg-card border-foreground/25']} style:left="{at}%" aria-hidden="true"></span>
								{/each}
								<SliderThumb aria-label="Size, percent of the most you can trade" class="bg-background border-foreground/70 size-3.5" />
							</SliderTrack>
						</SliderControl>
					</Slider>
				</div>
				<label class="field h-7 w-14 shrink-0 gap-0.5 px-2 text-xs">
					<input
						class="text-right tabular-nums disabled:opacity-60"
						inputmode="numeric"
						autocomplete="off"
						aria-label="Size, percent of the most you can trade"
						value={pctText}
						disabled={!maxQuantity?.gt(0) || busy}
						onfocus={() => (pctFocused = true)}
						onblur={() => (pctFocused = false)}
						oninput={(event) => {
							const text = event.currentTarget.value.replace(/\D/g, '').slice(0, 3)
							event.currentTarget.value = pctText = text
							setPct(Number(text || 0))
						}}
					/><span class="text-muted-foreground">%</span>
				</label>
			</div>
		</div>

		{#if position}
			<Check bind:checked={() => reduceOnly, setReduceOnly} disabled={busy}>Reduce only</Check>
		{/if}

		{#if rfqFailed}
			<Notice tone="warning">
				TrueCurrent didn’t load: orders go to the orderbook.
				<button type="button" class="text-foreground underline-offset-2 hover:underline" onclick={onretry}>Retry</button>
			</Notice>
		{:else if priceError && route === 'rfq'}
			<Notice>RFQ prices: {priceError}</Notice>
		{:else if inj !== undefined && inj < GAS_RESERVE}
			<Notice tone="warning"><span title={GAS_NOTE}>Low INJ for gas: {fmtRaw(inj, INJ_DECIMALS)} INJ</span></Notice>
		{:else if ok?.partial && type === 'market'}
			<Notice tone="warning">Thin orderbook: only part may fill.</Notice>
		{/if}

		<div class="flex flex-col items-center gap-1.5">
			<Button
				size="lg"
				variant={!connected() || needsSession ? 'default' : isLong ? 'long' : 'short'}
				class="w-full"
				disabled={connected() && !needsSession && (busy || !!problem || (route === 'rfq' && desk.checking))}
				aria-busy={busy}
				onclick={submit}
			>
				{#if working}
					<Spinner class="size-4" />{working}
				{:else if !connected()}
					Connect wallet
				{:else if route === 'rfq' && desk.checking}
					Checking one-click trading…
				{:else if needsSession}
					{desk.session ? 'Renew one-click trading' : 'Enable one-click trading'}
				{:else if problem}
					{problem}
				{:else}
					{action}
				{/if}
			</Button>
			{#if needsSession && !working}
				<button type="button" class={link} onclick={() => (forceBook = true)}>or sign this order in your wallet</button>
			{:else if forceBook && market.rfq && !working}
				<button type="button" class={link} onclick={() => (forceBook = false)}>Use one-click trading</button>
			{/if}
		</div>

		{#if offer}
			{@const t = offer.ticket}
			<div class="flex flex-col gap-2 text-xs" role="status">
				<p>
					No maker quoted {sizeText(t)}.
					<span class="text-muted-foreground tabular-nums">
						{#if offer.loading}
							Reading the orderbook…
						{:else if offer.estimate}
							The orderbook fills it near {fmtPrice(offer.estimate.average.toNumber())}{offer.estimate.filled ? '' : ', maybe not all of it'}; your wallet signs.
						{:else}
							No {t.direction === 'long' ? 'sellers' : 'buyers'} on the orderbook now.
						{/if}
					</span>
				</p>
				<div class="flex gap-1.5">
					<Button size="xs" variant="outline" disabled={offer.loading || !offer.estimate} onclick={() => offer && send(offer.ticket, 'book')}>Use the orderbook</Button>
					<Button size="xs" variant="ghost" class="text-muted-foreground" onclick={() => (offer = undefined)}>Dismiss</Button>
				</div>
			</div>
		{:else if status.kind === 'filled'}
			{@const f = status.fill}
			{@const all = str(f.quantity) === status.requested}
			<div class="text-xs" role="status">
				<p class="text-success">
					Filled {str(f.quantity)}{all ? '' : ` of ${status.requested}`}
					{market.baseSymbol}{#if f.avgPrice}&nbsp;at {fmtPrice(num(f.avgPrice))}{/if}
				</p>
				{#if !all}
					<p class="text-muted-foreground">{status.rested ? `The rest rests on the orderbook at ${fmtPrice(status.limit?.toNumber())}.` : 'The rest was not traded.'}</p>
				{/if}
				{#if f.makers.length > 1}
					<ul class="text-muted-foreground mt-1 flex flex-col tabular-nums">
						{#each f.makers as m (m.maker)}
							<li class="flex justify-between gap-3"><span class="font-mono">{short(m.maker, 8, 4)}</span><span>{str(m.quantity)} at {fmtPrice(num(m.price))}</span></li>
						{/each}
					</ul>
				{/if}
				<p class="mt-1 flex gap-3">
					<a class={link} href={txUrl(status.txHash)}>View transaction</a>
					{#if position && onprotect}<button type="button" class={link} onclick={() => position && onprotect(position)}>Add TP / SL</button>{/if}
				</p>
			</div>
		{:else if status.kind === 'placed'}
			<p class="text-muted-foreground flex flex-wrap gap-x-3 text-xs" role="status">
				{status.text}
				{#if position && onprotect && type === 'market'}<button type="button" class={link} onclick={() => position && onprotect(position)}>Add TP / SL</button>{/if}
			</p>
		{:else if status.kind === 'error'}
			<div class="text-xs" role="alert">
				<p class="text-destructive">{status.message}</p>
				{#if status.raw && status.raw !== status.message}<p class="text-muted-foreground mt-1 font-mono text-[11px] break-words">{status.raw}</p>{/if}
				{#if status.hint}<p class="text-muted-foreground mt-1">{status.hint}</p>{/if}
				{#if status.txHash}<a class="{link} mt-1 inline-block" href={txUrl(status.txHash)}>View transaction</a>{/if}
			</div>
		{/if}

		{#if ok}
			<dl class="rows -mx-3 border-t px-3 pt-2.5">
				{@render line('Price', `${type === 'limit' ? '' : '≈ '}${fmtPrice(ok.price.toNumber())}`, undefined, routeNote)}
				{#if type === 'market'}
					<div>
						<dt>Max slippage</dt>
						<dd class="-my-1 -mr-1.5"><SlippageSetting bind:bps={slippageBps} disabled={busy} /></dd>
					</div>
				{/if}
				{#if liquidation?.gt(0)}{@render line('Liquidation', `≈ ${fmtPrice(liquidation.toNumber())}`, 'warning')}{/if}
				{#if ok.margin.gt(0)}{@render line('Margin', cost(ok.margin))}{/if}
				{#if ok.fee.gt(0)}{@render line('Fee', cost(ok.fee))}{/if}
			</dl>
		{/if}
	</div>
</section>

<EnableDialog bind:open={enableOpen} renew={!!desk.session} />
