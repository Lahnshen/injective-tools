<script lang="ts">
	import { goto } from '$app/navigation'
	import Card from '$lib/components/Card.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPrice } from '$lib/format'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import { broadcast } from '$lib/injective/tx'
	import { loadTokens, tokenOf } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/svelte/collapsible'
	import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectLabel, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/svelte/select'
	import { newProposalBy } from '../api'
	import type { GovParams } from '../types'
	import { basicsProblem } from './basics'
	import DepositField from './DepositField.svelte'
	import {
		defaultReduceMargin,
		feeProblem,
		feeRuleText,
		marginProblem,
		maxLeverage,
		ORACLE_HINTS,
		ORACLE_LABELS,
		ORACLE_TYPES,
		parseDecimal,
		PERP_DEFAULTS,
		pctToRate,
		perpProblem,
		plain,
		suggestTicks,
		TICKER_MAX,
		USDC_DENOM,
		type OracleKind,
		type PerpMarketValues,
	} from './market'
	import { chainDecimals, fetchExchangeRules, insuranceFundExists, oraclePrice, perpMarketExists, perpMarketId, type ExchangeRules } from './market-data'
	import MarketField from './MarketField.svelte'
	import ProposalBasics from './ProposalBasics.svelte'

	// A perpetual market launch proposal: title and description, the market (ticker, quote token, oracle, margins, fees,
	// ticks; the rarely changed fields in a collapsed "Market settings" panel), the initial deposit. Defaults follow the
	// live perpetuals. The chain checks a proposal's contents only when it executes, after the vote, so the form checks
	// what it can first: no market with this ID (any status), no active perpetual with this ticker, a quote with chain
	// decimals; it warns when the oracle has no price or the market has no insurance fund yet (both needed at launch).
	// Props: params (gov parameters; undefined while loading, null when they couldn't be).
	let { params }: { params: GovParams | null | undefined } = $props()

	/** The pause in typing before a field's chain lookups run. */
	const DEBOUNCE_MS = 400

	let title = $state('')
	let description = $state('')
	let deposit = $state(0n)
	let depositError = $state('')
	/** Looking up the new proposal's id after the tx, before leaving the page. */
	let opening = $state(false)

	let ticker = $state('')
	let quote = $state<string>(USDC_DENOM)
	let oracleType = $state<OracleKind>(PERP_DEFAULTS.oracleType)
	let oracleBase = $state('')
	let oracleQuote = $state(ORACLE_HINTS[PERP_DEFAULTS.oracleType].usdcQuote ?? '')
	let initial = $state(PERP_DEFAULTS.initialMarginRatio)
	let maintenance = $state(PERP_DEFAULTS.maintenanceMarginRatio)
	let makerPct = $state(PERP_DEFAULTS.makerFeePct)
	let takerPct = $state(PERP_DEFAULTS.takerFeePct)
	let priceTick = $state('')
	let quantityTick = $state('')
	let minNotional = $state(PERP_DEFAULTS.minNotional)
	let reduce = $state('')
	let oiCap = $state(PERP_DEFAULTS.openNotionalCap)
	let syntheticPct = $state(PERP_DEFAULTS.syntheticFeePct)
	let settingsOpen = $state(false)
	/** Fields the user typed in: the defaults that follow other fields leave them alone. */
	let edited = $state({ price: false, quantity: false, reduce: false })
	/** Bumped by Retry: the lookups that failed run again. */
	let retry = $state(0)

	$effect(() => void loadTokens())

	let rules = $state<ExchangeRules>()
	let rulesError = $state(false)
	$effect(() => {
		void retry
		fetchExchangeRules().then(
			(r) => ((rules = r), (rulesError = false)),
			() => (rulesError = true),
		)
	})

	const bankOnly = (t: Token) => t.kind !== 'cw20' && t.kind !== 'other'
	const quoteSymbol = $derived(tokenOf(quote).symbol)
	const isUsdc = $derived(quote === USDC_DENOM)
	const hints = $derived(ORACLE_HINTS[oracleType])
	const oracleItems = ORACLE_TYPES.map((t) => ({ value: t, label: ORACLE_LABELS[t] }))

	/** The oracle quote every live USDC perpetual of this oracle type uses, when the quote is USDC. */
	function prefillOracleQuote() {
		if (isUsdc) oracleQuote = hints.usdcQuote ?? ''
	}

	// --- Values ---------------------------------------------------------------------------------------------------------

	const initialRatio = $derived(parseDecimal(initial))
	const leverage = $derived(maxLeverage(initialRatio))

	// The reduce margin ratio follows the initial one until edited.
	$effect(() => {
		if (!edited.reduce && initialRatio) reduce = plain(defaultReduceMargin(initialRatio))
	})

	const maker = $derived(parseDecimal(makerPct, { negative: true }))
	const taker = $derived(parseDecimal(takerPct))
	const synthetic = $derived(parseDecimal(syntheticPct))
	const cap = $derived(oiCap.trim() ? parseDecimal(oiCap) : undefined)

	const values = $derived<Partial<PerpMarketValues>>({
		ticker: ticker.trim(),
		quoteDenom: quote,
		oracleType,
		oracleBase: oracleBase.trim(),
		oracleQuote: oracleQuote.trim(),
		initialMarginRatio: initialRatio,
		maintenanceMarginRatio: parseDecimal(maintenance),
		reduceMarginRatio: parseDecimal(reduce),
		makerFee: maker && pctToRate(maker),
		takerFee: taker && pctToRate(taker),
		priceTick: parseDecimal(priceTick),
		quantityTick: parseDecimal(quantityTick),
		minNotional: parseDecimal(minNotional),
		syntheticFee: synthetic && pctToRate(synthetic),
		openNotionalCap: cap,
	})

	const fieldProblem = $derived(perpProblem(values) ?? (oiCap.trim() && !cap ? 'Check the OI cap' : undefined))
	const margins = $derived(marginProblem(values.initialMarginRatio, values.maintenanceMarginRatio, values.reduceMarginRatio))
	const fees = $derived(feeProblem(values.makerFee, values.takerFee, rules))
	const feesInvalid = $derived(!!fees && !fees.startsWith('Enter'))

	// --- Chain lookups ----------------------------------------------------------------------------------------------------

	/** Runs `load` after a pause in typing; cancelled when the effect reruns. */
	function later(load: () => void) {
		const timer = setTimeout(load, DEBOUNCE_MS)
		return () => clearTimeout(timer)
	}
	type Found<T> = { key: string; value?: T; error?: boolean }
	const settle = <T,>(key: string, promise: Promise<T>, set: (r: Found<T>) => void) =>
		promise.then(
			(value) => set({ key, value }),
			() => set({ key, error: true }),
		)

	// The quote's decimals in its bank metadata: the chain launches a perpetual only on a quote that has them.
	let quoteDecimals = $state<Found<number | undefined>>()
	$effect(() => {
		void retry
		const key = quote
		settle(key, chainDecimals(key), (r) => (quoteDecimals = r))
	})
	const quoteNow = $derived(quoteDecimals?.key === quote ? quoteDecimals : undefined)

	// The oracle's price for this feed: needed at launch, and it suggests the tick sizes.
	const oracleKey = $derived(values.oracleBase && values.oracleQuote ? `${oracleType}|${values.oracleBase}|${values.oracleQuote}` : '')
	let oracle = $state<Found<number | undefined>>()
	$effect(() => {
		void retry
		const [key, type, base, oq] = [oracleKey, oracleType, values.oracleBase!, values.oracleQuote!]
		if (key) return later(() => settle(key, oraclePrice(type, base, oq), (r) => (oracle = r)))
	})
	const oracleNow = $derived(oracle?.key === oracleKey ? oracle : undefined)
	const price = $derived(oracleNow?.value)

	// The market ID (oracle type, ticker, quote, oracle base and quote): no market may have it yet, and its insurance fund
	// must exist when the proposal executes.
	const marketId = $derived(oracleKey && values.ticker ? perpMarketId(values.ticker, quote, oracleType, values.oracleBase!, values.oracleQuote!) : '')
	let market = $state<Found<{ exists: boolean; fund: boolean }>>()
	$effect(() => {
		void retry
		const id = marketId
		if (!id) return
		return later(() =>
			settle(
				id,
				Promise.all([perpMarketExists(id), insuranceFundExists(id)]).then(([exists, fund]) => ({ exists, fund })),
				(r) => (market = r),
			),
		)
	})
	const marketNow = $derived(market?.key === marketId ? market : undefined)

	// Active perpetuals with this ticker. The market list loads sdk-ts, so it's imported once a ticker is typed.
	const tickerKey = $derived(values.ticker?.toUpperCase() ?? '')
	let tickerUse = $state<Found<boolean>>()
	$effect(() => {
		void retry
		const key = tickerKey
		if (!key) return
		return later(() =>
			settle(
				key,
				import('$lib/features/trade/markets').then(async ({ fetchMarkets }) =>
					(await fetchMarkets(['perp'])).some((m) => m.ticker.toUpperCase() === key),
				),
				(r) => (tickerUse = r),
			),
		)
	})
	const tickerNow = $derived(tickerUse?.key === tickerKey ? tickerUse : undefined)

	// Tick sizes from the oracle price, until edited.
	$effect(() => {
		const s = suggestTicks(price, 1)
		if (!edited.price && s.priceTick) priceTick = s.priceTick
		if (!edited.quantity && s.quantityTick) quantityTick = s.quantityTick
	})

	const noPrice = $derived(!!oracleNow && !oracleNow.error && oracleNow.value === undefined)
	const noFund = $derived(!!marketNow?.value && !marketNow.value.exists && !marketNow.value.fund)
	const lookupFailed = $derived(!!(quoteNow?.error || oracleNow?.error || marketNow?.error || tickerNow?.error || rulesError))

	// --- Problem --------------------------------------------------------------------------------------------------------------

	const marketProblem = $derived.by(() => {
		if (!quoteNow) return 'Checking quote…'
		if (quoteNow.error) return 'Couldn’t check quote'
		if (quoteNow.value === undefined) return 'Quote not supported'
		const local = fieldProblem ?? margins ?? fees
		if (local) return local
		if (!rules) return rulesError ? 'Couldn’t load fee rules' : 'Loading…'
		if (!tickerNow || !marketNow) return 'Checking market…'
		if (tickerNow.error || marketNow.error) return 'Couldn’t check market'
		if (marketNow.value?.exists) return 'Market already exists'
		if (tickerNow.value) return 'Ticker already used'
	})

	const problem = $derived(
		opening ? 'Opening proposal…' : (basicsProblem(title, description) ?? marketProblem ?? (depositError || undefined)),
	)

	/** Who sent the proposal and when (ms, taken before signing), to find it afterwards. */
	let sent: { proposer: string; at: number } | undefined

	// The message builder (sdk-ts) loads with the first press, not with the page.
	async function run() {
		const { perpProposalMsg } = await import('./market-msgs')
		const proposer = wallet.injectiveAddress
		if (!proposer || problem) throw new Error(problem ?? 'Connect a wallet first.')
		sent = { proposer, at: Date.now() }
		return broadcast(perpProposalMsg({ proposer, title: title.trim(), description: description.trim(), deposit }, values as PerpMarketValues))
	}

	// The LCD can lag a block behind the tx, so a miss is tried once more before falling back to the list.
	async function openProposal() {
		if (!sent) return
		opening = true
		let id: number | undefined
		for (let attempt = 0; attempt < 2 && id === undefined; attempt++) {
			if (attempt) await new Promise((resolve) => setTimeout(resolve, 2_000))
			id = await newProposalBy(sent.proposer, sent.at).catch(() => undefined)
		}
		await goto(id === undefined ? '/governance' : `/governance/${id}`)
	}

	/** A problem in a field of the collapsed panel colours its trigger. */
	const SETTINGS_PROBLEMS = ['Enter a min notional', 'Min notional too precise', 'Check the OI cap', 'Check the synthetic fee', 'Reduce below initial', 'Enter a reduce margin']
	const settingsInvalid = $derived([fieldProblem, margins].some((p) => p && SETTINGS_PROBLEMS.includes(p)))
</script>

<Card bodyClass="pt-2.5">
	<ProposalBasics bind:title bind:description />
	<div class="-mx-3 mt-3 border-t px-3 pt-2.5">
		<h2 class="mb-2 leading-5 font-medium">Market</h2>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<MarketField
				label="Ticker"
				bind:value={ticker}
				numeric={false}
				placeholder="XYZ/{quoteSymbol} PERP"
				invalid={fieldProblem === 'Ticker too long' || tickerNow?.value === true}
				hint={fieldProblem === 'Ticker too long' ? `${TICKER_MAX} characters at most`
				: tickerNow?.value ? 'An active perpetual has this ticker'
				: undefined}
			/>
			<div class="flex min-w-0 flex-col gap-1.5">
				<span class="text-muted-foreground flex h-4 items-center text-xs">Quote</span>
				<TokenSelect bind:value={quote} label="Quote token" filter={bankOnly} field onchange={prefillOracleQuote} />
				{#if quoteNow && !quoteNow.error && quoteNow.value === undefined}
					<p class="text-destructive text-xs leading-4">No decimals on chain for this token</p>
				{/if}
			</div>

			<Select
				items={oracleItems}
				value={oracleType}
				onValueChange={(next) => {
					if (typeof next !== 'string' || next === oracleType) return
					oracleType = next as OracleKind
					prefillOracleQuote()
				}}
			>
				<div class="flex min-w-0 flex-col gap-1.5">
					<SelectLabel class="text-muted-foreground flex h-4 items-center text-xs font-normal">Oracle</SelectLabel>
					<SelectTrigger
						class="field hover:bg-foreground/[0.04] focus-visible:ring-ring justify-between text-left text-[13px] font-normal focus-visible:ring-2"
					>
						<SelectValue class="min-w-0 truncate" />
						<ChevronDownIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
					</SelectTrigger>
				</div>
				<SelectContent sideOffset={6} class="overlay w-(--anchor-width) min-w-48 overflow-hidden p-0">
					<SelectList class="p-1">
						{#each oracleItems as item (item.value)}
							<SelectItem value={item.value} label={item.label} class="data-highlighted:bg-muted flex h-9 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none">
								<span class="min-w-0 flex-1 truncate">{item.label}</span>
								<SelectItemIndicator class="w-3.5 shrink-0"><CheckIcon class="size-3.5" aria-hidden="true" /></SelectItemIndicator>
							</SelectItem>
						{/each}
					</SelectList>
				</SelectContent>
			</Select>
			<MarketField
				label="Oracle quote"
				bind:value={oracleQuote}
				numeric={false}
				placeholder={hints.usdcQuote ?? 'Feed ID'}
				info={oracleType === 'Provider' ? 'The provider’s name.' : `The ${ORACLE_LABELS[oracleType]} feed for the quote token.`}
			/>
			<MarketField
				label="Oracle base"
				class="sm:col-span-2"
				bind:value={oracleBase}
				numeric={false}
				placeholder={hints.base}
				info={oracleType === 'Provider' ? 'The symbol the provider publishes.' : `The ${ORACLE_LABELS[oracleType]} feed for the asset.`}
			>
				{#snippet note()}
					{#if price !== undefined}<span title="The oracle’s price now">Price {fmtPrice(price)}</span>{/if}
				{/snippet}
			</MarketField>

			<MarketField
				label="Initial margin"
				bind:value={initial}
				placeholder={PERP_DEFAULTS.initialMarginRatio}
				info="The margin a new position needs, as a share of its value. It sets the highest leverage."
				invalid={!!margins && margins !== 'Reduce below initial' && !margins.startsWith('Enter')}
			>
				{#snippet note()}
					{#if leverage}{leverage}x max{/if}
				{/snippet}
			</MarketField>
			<MarketField
				label="Maintenance margin"
				bind:value={maintenance}
				placeholder={PERP_DEFAULTS.maintenanceMarginRatio}
				info="A position below this margin ratio is liquidated. Lower than the initial margin."
				invalid={margins === 'Maintenance ≥ initial'}
			/>
			<MarketField label="Maker fee" bind:value={makerPct} suffix="%" info={feeRuleText(rules)} invalid={feesInvalid} />
			<MarketField label="Taker fee" bind:value={takerPct} suffix="%" invalid={feesInvalid} />
			<MarketField
				label="Min price tick"
				bind:value={priceTick}
				suffix={quoteSymbol}
				placeholder="0.001"
				info="Prices move in steps of this size. A power of 10."
				invalid={!!fieldProblem?.startsWith('Price tick')}
				oninput={() => (edited.price = true)}
			/>
			<MarketField
				label="Min quantity tick"
				bind:value={quantityTick}
				placeholder="0.001"
				info="Order sizes move in steps of this size, in the base asset. A power of 10."
				invalid={!!fieldProblem?.startsWith('Quantity tick')}
				oninput={() => (edited.quantity = true)}
			/>

			<Collapsible bind:open={settingsOpen} class="-mx-3 border-t px-3 pt-2.5 sm:col-span-2">
				<!-- min-h-0: ui-sdk's default look gives a collapsible trigger a 32px minimum height. -->
				<CollapsibleTrigger
					class={[
						'hover:text-foreground flex h-4 min-h-0 w-full min-w-0 items-center gap-1 border-0 bg-transparent p-0 text-xs transition-colors outline-none focus-visible:underline',
						settingsInvalid ? 'text-destructive' : 'text-muted-foreground',
					]}
				>
					<span class="text-foreground shrink-0 font-medium">Market settings</span>
					<ChevronDownIcon class={['size-3 shrink-0 transition-transform duration-200', settingsOpen && 'rotate-180']} aria-hidden="true" />
				</CollapsibleTrigger>
				<CollapsiblePanel class="h-(--collapsible-panel-height) overflow-hidden p-0 transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0">
					<div class="grid grid-cols-1 gap-3 pt-2.5 sm:grid-cols-2">
						<MarketField
							label="Min notional"
							bind:value={minNotional}
							suffix={quoteSymbol}
							placeholder={PERP_DEFAULTS.minNotional}
							info="The smallest order value the market accepts."
							invalid={fieldProblem === 'Enter a min notional' || fieldProblem === 'Min notional too precise'}
						/>
						<MarketField
							label="Open interest cap"
							bind:value={oiCap}
							suffix={quoteSymbol}
							placeholder="No cap"
							info="The most open interest the market allows, as notional in the quote token. Empty: no cap."
							invalid={fieldProblem === 'Check the OI cap'}
						/>
						<MarketField
							label="Reduce margin"
							bind:value={reduce}
							info="At least the initial margin. Every live perpetual uses three times it."
							invalid={margins === 'Reduce below initial'}
							oninput={(v) => (edited.reduce = v.trim() !== '')}
						/>
						<MarketField
							label="Synthetic trade fee"
							bind:value={syntheticPct}
							suffix="%"
							info="The fee on synthetic trades (RFQ fills)."
							invalid={fieldProblem === 'Check the synthetic fee'}
						/>
					</div>
				</CollapsiblePanel>
			</Collapsible>
		</div>

		{#if lookupFailed}
			<Notice tone="destructive" class="mt-3">
				<span class="flex flex-wrap items-center gap-x-2">
					Couldn’t check this market on chain.
					<Button variant="link" size="xs" class="h-auto p-0 text-xs" onclick={() => retry++}>Retry</Button>
				</span>
			</Notice>
		{/if}
		{#if noPrice}
			<Notice tone="warning" class="mt-3">
				<span class="inline-flex items-center gap-1">
					The oracle has no price for this feed
					<InfoTip
						label="About the oracle price"
						text="The chain launches a perpetual only when its oracle has a price for the base and quote feeds. Check the feed IDs, or make sure the feed is live before the vote ends."
					/>
				</span>
			</Notice>
		{/if}
		{#if noFund && !lookupFailed}
			<Notice tone="warning" class="mt-3">
				<span class="inline-flex items-center gap-1">
					No insurance fund for this market yet
					<InfoTip
						label="About the insurance fund"
						text="The chain launches a perpetual only if an insurance fund exists for its exact ticker, quote token and oracle. Create one (insurance module, MsgCreateInsuranceFund) before the vote ends, or the proposal fails when it executes."
					/>
				</span>
			</Notice>
		{/if}
	</div>
	<div class="-mx-3 mt-3 border-t px-3 pt-3"><DepositField {params} bind:value={deposit} bind:error={depositError} /></div>
	<TxButton class="mt-3" label="Submit proposal" {run} disabled={!!problem} disabledReason={problem} successTitle="Proposal submitted" onSuccess={() => void openProposal()} />
</Card>
