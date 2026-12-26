<script lang="ts">
	import { goto } from '$app/navigation'
	import Card from '$lib/components/Card.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { broadcast } from '$lib/injective/tx'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { newProposalBy } from '../api'
	import type { GovParams } from '../types'
	import { basicsProblem } from './basics'
	import DepositField from './DepositField.svelte'
	import { feeProblem, feeRuleText, parseDecimal, pctToRate, SPOT_DEFAULTS, type SpotMarketValues } from './market'
	import { fetchExchangeRules, type ExchangeRules } from './market-data'
	import MarketField from './MarketField.svelte'
	import MarketSpotFields from './MarketSpotFields.svelte'
	import ProposalBasics from './ProposalBasics.svelte'

	// A spot market launch proposal: title and description, the market (MarketSpotFields), maker and taker fees, the
	// initial deposit. Once it is on chain, the page opens the proposal.
	// Props: params (gov parameters; undefined while loading, null when they couldn't be).
	let { params }: { params: GovParams | null | undefined } = $props()

	let title = $state('')
	let description = $state('')
	let market = $state<SpotMarketValues>()
	let marketProblem = $state('')
	let makerPct = $state(SPOT_DEFAULTS.makerFeePct)
	let takerPct = $state(SPOT_DEFAULTS.takerFeePct)
	let deposit = $state(0n)
	let depositError = $state('')
	/** Looking up the new proposal's id after the tx, before leaving the page. */
	let opening = $state(false)

	let rules = $state<ExchangeRules>()
	let rulesError = $state(false)
	$effect(() => {
		fetchExchangeRules().then(
			(r) => (rules = r),
			() => (rulesError = true),
		)
	})

	const makerFee = $derived(parseDecimal(makerPct, { negative: true }))
	const takerFee = $derived(parseDecimal(takerPct))
	const fees = $derived(feeProblem(makerFee && pctToRate(makerFee), takerFee && pctToRate(takerFee), rules))
	/** A fee problem past an empty field is about the pair: both fields show it. */
	const feesInvalid = $derived(!!fees && !fees.startsWith('Enter'))

	const problem = $derived(
		opening ? 'Opening proposal…'
		: (basicsProblem(title, description) ??
			(marketProblem || undefined) ??
			fees ??
			(rules ? undefined : rulesError ? 'Couldn’t load fee rules' : 'Loading…') ??
			(depositError || undefined)),
	)

	/** Who sent the proposal and when (ms, taken before signing), to find it afterwards. */
	let sent: { proposer: string; at: number } | undefined

	// The message builder (sdk-ts) loads with the first press, not with the page.
	async function run() {
		const { spotProposalMsg } = await import('./market-msgs')
		const proposer = wallet.injectiveAddress
		if (!proposer || problem || !market || !makerFee || !takerFee) throw new Error(problem ?? 'Connect a wallet first.')
		sent = { proposer, at: Date.now() }
		const msg = spotProposalMsg(
			{ proposer, title: title.trim(), description: description.trim(), deposit },
			{ ...market, makerFee: pctToRate(makerFee), takerFee: pctToRate(takerFee) },
		)
		return broadcast(msg)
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
</script>

<Card bodyClass="pt-2.5">
	<ProposalBasics bind:title bind:description />
	<div class="-mx-3 mt-3 border-t px-3 pt-2.5">
		<h2 class="mb-2 leading-5 font-medium">Market</h2>
		<MarketSpotFields mode="proposal" bind:values={market} bind:problem={marketProblem}>
			<MarketField label="Maker fee" bind:value={makerPct} suffix="%" info={feeRuleText(rules)} invalid={feesInvalid} />
			<MarketField label="Taker fee" bind:value={takerPct} suffix="%" invalid={feesInvalid} />
		</MarketSpotFields>
	</div>
	<div class="-mx-3 mt-3 border-t px-3 pt-3"><DepositField {params} bind:value={deposit} bind:error={depositError} /></div>
	<TxButton class="mt-3" label="Submit proposal" {run} disabled={!!problem} disabledReason={problem} successTitle="Proposal submitted" onSuccess={() => void openProposal()} />
</Card>
