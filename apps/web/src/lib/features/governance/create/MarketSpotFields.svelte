<script lang="ts">
	import type { Snippet } from 'svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPrice } from '$lib/format'
	import { loadTokens, tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import type { BigNumber } from '@injectivelabs/utils/big-number'
	import { chainDecimals, fetchDenomMinNotionals, spotMarketExists, spotMarketId } from './market-data'
	import {
		minPriceTick,
		minQuantityTick,
		pairTicker,
		parseDecimal,
		plain,
		spotProblem,
		suggestTicks,
		TICKER_MAX,
		USDC_DENOM,
		type SpotMarketValues,
	} from './market'
	import MarketField from './MarketField.svelte'

	// The spot market fields the spot proposal and the instant listing share, as a grid for the form's card: base and
	// quote tokens (bank denoms only), ticker (BASE/QUOTE until edited), min notional, price and quantity ticks (suggested
	// from the tokens' USD prices for each new pair until edited). It reads the decimals from the chain's denom metadata
	// (the chain refuses others) and checks the pair has no market yet, in any status.
	// `mode`: 'proposal' (v1 chain format checks) or 'instant' (quotes limited to the denoms the chain gives a min notional,
	// with at least that notional). `children` renders more cells at the end of the grid.
	// Props: mode, bind:values (the market, when its fields parse), bind:problem (why it can't be sent, or ''), children?.
	interface Props {
		mode: 'proposal' | 'instant'
		values?: SpotMarketValues
		problem?: string
		children?: Snippet
	}
	let { mode, values = $bindable(), problem = $bindable(''), children }: Props = $props()

	const legacy = $derived(mode === 'proposal')

	let base = $state<string>()
	let quote = $state<string>(USDC_DENOM)
	let ticker = $state('')
	let priceTick = $state('')
	let quantityTick = $state('')
	let minNotional = $state('')
	/** Fields the user typed in since the pair last changed: suggestions leave them alone. */
	let edited = { ticker: false, price: false, quantity: false, notional: false }

	$effect(() => void loadTokens())

	// --- Quote limits (instant listings) -------------------------------------------------------------------------------

	let floors = $state<Record<string, BigNumber>>()
	let floorsError = $state(false)
	$effect(() => {
		if (mode !== 'instant') return
		fetchDenomMinNotionals().then(
			(f) => (floors = f),
			() => (floorsError = true),
		)
	})
	const quoteOptions = $derived<Token[] | undefined>(mode === 'instant' && floors ? Object.keys(floors).map((d) => tokenOf(d)) : undefined)
	const floor = $derived(mode === 'instant' && quote ? floors?.[quote] : undefined)

	const bankOnly = (t: Token) => t.kind !== 'cw20' && t.kind !== 'other'

	// --- Decimals ----------------------------------------------------------------------------------------------------------

	/** Each denom's metadata decimals once read (null: none on chain), or 'error'. */
	let metadata = $state<Record<string, number | null | 'error'>>({})
	let retry = $state(0)
	$effect(() => {
		void retry
		for (const denom of [base, quote]) {
			if (!denom || (denom in metadata && metadata[denom] !== 'error')) continue
			chainDecimals(denom).then(
				(d) => (metadata = { ...metadata, [denom]: d ?? null }),
				() => (metadata = { ...metadata, [denom]: 'error' }),
			)
		}
	})

	/** The chain's decimals for a denom; else the token list's for a listed token; undefined while unknown. */
	function decimalsOf(denom: string | undefined): number | undefined {
		if (!denom) return undefined
		const meta = metadata[denom]
		if (typeof meta === 'number') return meta
		const listed = tokens.byDenom[denom]
		return meta === null && listed && !listed.sources.includes('placeholder') ? listed.decimals : undefined
	}
	const baseDecimals = $derived(decimalsOf(base))
	const quoteDecimals = $derived(decimalsOf(quote))
	const readingDecimals = $derived([base, quote].some((d) => d && !(d in metadata)))
	const decimalsError = $derived([base, quote].some((d) => d && metadata[d] === 'error'))

	// --- Existing market ---------------------------------------------------------------------------------------------------

	let exists = $state<boolean | 'error'>()
	$effect(() => {
		void retry
		exists = undefined
		if (!base || !quote || base === quote) return
		const pair = `${base}|${quote}`
		spotMarketExists(spotMarketId(base, quote)).then(
			(found) => `${base}|${quote}` === pair && (exists = found),
			() => `${base}|${quote}` === pair && (exists = 'error'),
		)
	})

	// --- Suggestions -------------------------------------------------------------------------------------------------------

	const baseSymbol = $derived(base ? tokenOf(base).symbol : '')
	const quoteSymbol = $derived(quote ? tokenOf(quote).symbol : '')
	/** Quote per base from the USD prices, when both are known. */
	const price = $derived.by(() => {
		const [b, q] = [base && tokens.prices[base], quote && tokens.prices[quote]]
		return b && q ? b / q : undefined
	})

	// A new pair: suggestions apply to every field again.
	let lastPair = ''
	$effect(() => {
		const pair = `${base}|${quote}`
		if (pair === lastPair) return
		lastPair = pair
		edited = { ticker: false, price: false, quantity: false, notional: false }
	})

	$effect(() => {
		const auto = pairTicker(baseSymbol, quoteSymbol)
		if (!edited.ticker) ticker = auto
	})

	$effect(() => {
		void `${base}|${quote}`
		if (baseDecimals === undefined || quoteDecimals === undefined) return
		const quoteUsd = quote ? tokens.prices[quote] : undefined
		const s = suggestTicks(price, quoteUsd)
		const lowest = minPriceTick(baseDecimals, quoteDecimals, legacy)
		const raise = (v: string | undefined, min: BigNumber) => (v === undefined ? '' : plain(parseDecimal(v)!.lt(min) ? min : parseDecimal(v)!))
		if (!edited.price) priceTick = raise(s.priceTick, lowest)
		if (!edited.quantity) quantityTick = raise(s.quantityTick, minQuantityTick(baseDecimals))
		if (!edited.notional) minNotional = floor ? plain(floor) : (s.minNotional ?? '')
	})

	// --- Values and problem ------------------------------------------------------------------------------------------------

	const parsed = $derived({
		ticker: ticker.trim(),
		baseDenom: base,
		quoteDenom: quote,
		baseDecimals,
		quoteDecimals,
		priceTick: parseDecimal(priceTick),
		quantityTick: parseDecimal(quantityTick),
		minNotional: parseDecimal(minNotional),
	})
	const fieldProblem = $derived(spotProblem(parsed, { legacy, notionalFloor: floor }))

	const computed = $derived.by((): { values?: SpotMarketValues; problem: string } => {
		if (mode === 'instant' && !floors) return { problem: floorsError ? 'Couldn’t load quotes' : 'Loading…' }
		if (fieldProblem === 'Unknown token decimals' && readingDecimals) return { problem: 'Checking tokens…' }
		if (fieldProblem === 'Unknown token decimals' && decimalsError) return { problem: 'Couldn’t read decimals' }
		if (mode === 'instant' && quote && !floor) return { problem: 'Quote not supported' }
		if (fieldProblem) return { problem: fieldProblem }
		const values = parsed as SpotMarketValues
		if (exists === undefined) return { values, problem: 'Checking market…' }
		if (exists === 'error') return { values, problem: 'Couldn’t check market' }
		if (exists) return { values, problem: 'Market already exists' }
		return { values, problem: '' }
	})

	$effect(() => {
		values = computed.values
		problem = computed.problem
	})

	/** The hint under a field the problem is about. */
	const priceHint = $derived(
		fieldProblem === 'Price tick too small' && baseDecimals !== undefined && quoteDecimals !== undefined
			? `At least ${plain(minPriceTick(baseDecimals, quoteDecimals, legacy))} for these decimals`
			: fieldProblem === 'Price tick: a power of 10' ? 'A power of 10: 1, 0.1, 0.01…'
			: undefined,
	)
	const quantityHint = $derived(
		fieldProblem === 'Quantity tick too small' && baseDecimals !== undefined ? `At least ${plain(minQuantityTick(baseDecimals))}`
		: fieldProblem === 'Quantity tick: a power of 10' ? 'A power of 10: 1, 0.1, 0.01…'
		: fieldProblem === 'Ticks too small' ? 'Price tick × quantity tick ≥ 1e-18'
		: undefined,
	)
	const notionalHint = $derived(fieldProblem?.startsWith('Min notional ≥') ? `At least ${floor && plain(floor)} ${quoteSymbol} here` : undefined)
</script>

{#snippet tokenField(label: string, which: 'base' | 'quote')}
	<div class="flex min-w-0 flex-col gap-1.5">
		<span class="text-muted-foreground flex h-4 items-center text-xs">{label}</span>
		{#if which === 'base'}
			<TokenSelect bind:value={base} label="Base token" filter={bankOnly} exclude={quote} field />
		{:else}
			<TokenSelect bind:value={quote} label="Quote token" tokens={quoteOptions} filter={bankOnly} exclude={base} field />
		{/if}
	</div>
{/snippet}

<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
	{@render tokenField('Base', 'base')}
	{@render tokenField('Quote', 'quote')}
	<MarketField
		label="Ticker"
		bind:value={ticker}
		numeric={false}
		placeholder="BASE/QUOTE"
		invalid={fieldProblem === 'Ticker too long'}
		hint={fieldProblem === 'Ticker too long' ? `${TICKER_MAX} characters at most` : undefined}
		oninput={(v) => (edited.ticker = v.trim() !== '')}
	/>
	<MarketField
		label="Min notional"
		bind:value={minNotional}
		suffix={quoteSymbol}
		placeholder="1"
		info="The smallest order value the market accepts, in the quote token."
		invalid={!!notionalHint}
		hint={notionalHint}
		oninput={() => (edited.notional = true)}
	/>
	<MarketField
		label="Min price tick"
		bind:value={priceTick}
		suffix={quoteSymbol}
		placeholder="0.001"
		info="Prices move in steps of this size. A power of 10."
		invalid={!!priceHint}
		hint={priceHint}
		oninput={() => (edited.price = true)}
	>
		{#snippet note()}
			{#if price !== undefined}<span title="From the tokens’ USD prices">≈ {fmtPrice(price)}</span>{/if}
		{/snippet}
	</MarketField>
	<MarketField
		label="Min quantity tick"
		bind:value={quantityTick}
		suffix={baseSymbol}
		placeholder="0.01"
		info="Order sizes move in steps of this size. A power of 10."
		invalid={!!quantityHint}
		hint={quantityHint}
		oninput={() => (edited.quantity = true)}
	/>
	{@render children?.()}
</div>

{#if exists === 'error' || decimalsError}
	<Notice tone="destructive" class="mt-3 items-center">
		<span class="flex flex-wrap items-center gap-x-2">
			Couldn’t check this pair on chain.
			<Button variant="link" size="xs" class="h-auto p-0 text-xs" onclick={() => retry++}>Retry</Button>
		</span>
	</Notice>
{/if}
