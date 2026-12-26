<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import ArrowRightIcon from '$lib/icons/arrow-right-line.svelte'
	import { fmtRaw } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { spendable } from '$lib/injective/gas'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import type { BigNumber } from '@injectivelabs/utils/big-number'
	import type { SpotMarketValues } from './market'
	import { fetchExchangeRules, type ExchangeRules } from './market-data'
	import MarketSpotFields from './MarketSpotFields.svelte'

	// An instant spot listing: no vote and no deposit, the lister pays the chain's listing fee (20 INJ) and the market
	// opens in the same block with the default fee rates. Quotes are limited to the denoms the chain sets a min notional
	// for. Once listed, a link opens the pair on Swap's limit tab.
	let market = $state<SpotMarketValues>()
	let marketProblem = $state('')

	let rules = $state<ExchangeRules>()
	let rulesError = $state(false)
	$effect(() => {
		fetchExchangeRules().then(
			(r) => (rules = r),
			() => (rulesError = true),
		)
	})

	const fee = $derived(rules && rules.listingFee.denom === INJ_DENOM ? BigInt(rules.listingFee.amount) : undefined)
	const available = $derived(spendable(INJ_DENOM, knownBalance(INJ_DENOM)))
	const pct = (rate: BigNumber) => `${rate.shiftedBy(2).toFixed()}%`
	const feesText = $derived(
		rules
			? `The market opens with the chain’s default fees: maker ${pct(rules.defaultSpotFees.maker)}, taker ${pct(rules.defaultSpotFees.taker)}. Governance can change them later.`
			: undefined,
	)

	/** The pair listed in this visit, for the trade link (the market list is cached, so it still reads as free). */
	let listed = $state<{ base: string; quote: string; ticker: string }>()
	const isListed = $derived(!!listed && listed.base === market?.baseDenom && listed.quote === market?.quoteDenom)

	const problem = $derived(
		isListed ? 'Market listed'
		: marketProblem ? marketProblem
		: rulesError ? 'Couldn’t load the fee'
		: !rules ? 'Loading…'
		: fee === undefined ? 'Fee not in INJ'
		: available !== undefined && available < fee ? 'Not enough INJ'
		: undefined,
	)

	// The message builder (sdk-ts) loads with the first press, not with the page.
	async function run() {
		const { instantListingMsg } = await import('./market-msgs')
		const sender = wallet.injectiveAddress
		if (!sender || problem || !market) throw new Error(problem ?? 'Connect a wallet first.')
		const values = market
		const result = await broadcast(instantListingMsg(sender, values))
		listed = { base: values.baseDenom, quote: values.quoteDenom, ticker: values.ticker }
		return result
	}

	const tradeHref = $derived(listed && `/swap?from=${encodeURIComponent(listed.base)}&to=${encodeURIComponent(listed.quote)}&tab=limit`)
</script>

<Card bodyClass="pt-2.5">
	<MarketSpotFields mode="instant" bind:values={market} bind:problem={marketProblem} />
	<div class="-mx-3 mt-3 flex items-center gap-1 border-t px-3 pt-2.5 text-xs leading-4">
		<span class="text-muted-foreground">Listing fee</span>
		{#if feesText}<InfoTip text={feesText} label="About the market’s fees" />{/if}
		<span class="ml-auto tabular-nums">
			{#if fee !== undefined}
				{fmtRaw(fee, INJ_DECIMALS)} INJ
			{:else if rules}
				{rules.listingFee.amount} {tokenOf(rules.listingFee.denom).symbol}
			{:else}
				<span class="skeleton inline-block h-3 w-12 align-middle"></span>
			{/if}
		</span>
	</div>
	{#if listed && tradeHref}
		<Notice class="mt-3">
			<span class="flex flex-wrap items-center gap-x-2">
				{listed.ticker} is live.
				<a class="text-foreground inline-flex items-center gap-0.5 font-medium underline-offset-2 hover:underline" href={tradeHref}>
					Trade it <ArrowRightIcon class="size-3.5" aria-hidden="true" />
				</a>
			</span>
		</Notice>
	{/if}
	<TxButton class="mt-2.5" label="List market" {run} disabled={!!problem} disabledReason={problem} successTitle="Market listed" />
</Card>
