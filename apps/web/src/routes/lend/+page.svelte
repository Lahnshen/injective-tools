<script lang="ts">
	// Hydro Lending. With a position: the account's net worth, health and interest, then what it supplies and borrows.
	// Without: the market's figures. Then the market's assets, each opening to where its rate goes, and a dialog for
	// supply, withdraw, borrow and repay. Data: /api/lend (apps/api/src/routes/lend.ts) and the loan contract's rate models;
	// logic and messages: $lib/features/lend.
	import BigStat from '$lib/components/BigStat.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import ActionModal from '$lib/features/lend/ActionModal.svelte'
	import Markets from '$lib/features/lend/Markets.svelte'
	import Overview from '$lib/features/lend/Overview.svelte'
	import Positions from '$lib/features/lend/Positions.svelte'
	import { isDust, loadAccount, loadMarkets, usdOf, type Action, type LendMarket } from '$lib/features/lend/lending'
	import { bestSupply, marketTotals } from '$lib/features/lend/overview'
	import { loadRateModels } from '$lib/features/lend/rates'
	import { loadLsdAprs } from '$lib/features/liquid/apr'
	import { HINJ_DENOM, YINJ_DENOM } from '$lib/features/liquid/hydro'
	import { apiGet } from '$lib/api'
	import { fmtPct, fmtUsd } from '$lib/format'
	import { afterTx } from '$lib/poll'
	import { resource } from '$lib/resource.svelte'
	import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'
	import { connected, wallet } from '$lib/wallet/wallet.svelte'
	import { onMount } from 'svelte'

	const FHINJ_DENOM = 'cw20:inj1mgvmfup2878hdvt7gvxnpwwehh8rta4shnltkc'

	const address = $derived(wallet.injectiveAddress)

	const market = resource(() => 'lend:markets', () => loadMarkets())
	const models = resource(() => 'lend:rate-models', () => loadRateModels())
	/** What hINJ, yINJ (staking) and fhINJ (Hydro's farm) earn on top of lending interest, by denom. */
	const extra = resource(
		() => 'lend:extra-aprs',
		async () => {
			const [staking, hydro] = await Promise.allSettled([loadLsdAprs(), apiGet<{ farmApr?: number }>('/lend/hydro/apr')])
			const lsd = staking.status === 'fulfilled' ? staking.value : undefined
			return { [HINJ_DENOM]: lsd?.hinj, [YINJ_DENOM]: lsd?.yinj, [FHINJ_DENOM]: hydro.status === 'fulfilled' ? hydro.value.farmApr : undefined } as Record<string, number | undefined>
		},
	)
	// Right after a tx the API's 10 s cache is skipped once.
	let fresh = false
	const mine = resource(
		() => (address ? `lend:account:${address}` : undefined),
		() => {
			const skip = fresh
			fresh = false
			return loadAccount(address!, skip)
		},
	)

	onMount(() => {
		if (!tokens.loaded) void loadTokens() // for the asset logos
	})

	const data = $derived(market.value)
	const account = $derived(address ? mine.value : undefined)
	const extraAprs = $derived(extra.value)

	const markets = $derived([...(data?.markets ?? [])].sort((a, b) => usdOf(b, BigInt(b.totalSupplied)) - usdOf(a, BigInt(a.totalSupplied))))
	const marketOf = (denom: string) => data?.markets.find((m) => m.denom === denom)
	/** The liquidation LTV when every asset shares it (they do today: 85%). */
	const liquidationLtv = $derived(new Set(markets.map((m) => m.liquidationLtv)).size === 1 ? markets[0]?.liquidationLtv : undefined)
	const ltvHint = $derived(
		`Every deposit is collateral. Max LTV is how much of an asset’s value you can borrow against${liquidationLtv ? `; past ${fmtPct(liquidationLtv, 0)} your collateral can be liquidated` : ''}.`,
	)

	/** Assets that earn staking (hINJ, yINJ) or farm (fhINJ) yield on top of lending interest. */
	const EXTRA_YIELD = new Set([HINJ_DENOM, YINJ_DENOM, FHINJ_DENOM])
	const NO_EXTRA = 'Staking yield unavailable right now'
	/** The full supply APY. Undefined for an LST whose extra yield is unknown: its lending interest alone would understate it. */
	const supplyYield = (m: LendMarket) => {
		if (!EXTRA_YIELD.has(m.denom)) return m.supplyApy
		const value = extraAprs?.[m.denom]
		return value === undefined ? undefined : m.supplyApy + value
	}
	const aprLoading = $derived(!extraAprs && !extra.error)

	const totals = $derived(marketTotals(markets))
	const borrowedShare = $derived(totals.supplied > 0 ? totals.borrowed / totals.supplied : 0)
	const best = $derived(bestSupply(markets, supplyYield))

	/** The account's figures and positions show only when it has some. */
	const hasPosition = $derived(!!account && (account.deposits.some((p) => !isDust(p)) || account.debts.length > 0))
	// The account is being read for the first time: its figures, not the market's, may be coming.
	const accountPending = $derived(connected() && !!address && !account && !mine.error)

	// --- The dialog ---

	let modalOpen = $state(false)
	let modalAction = $state<Action>('supply')
	let modalDenom = $state<string>()
	const modalMarket = $derived(modalDenom ? marketOf(modalDenom) : undefined)

	function open(action: Action, denom: string) {
		modalAction = action
		modalDenom = denom
		modalOpen = true
	}

	function changed() {
		void market.refresh()
		const owner = address
		afterTx(() => {
			if (!owner || owner !== wallet.injectiveAddress) return
			fresh = true
			void mine.refresh()
		})
	}
</script>

<!-- A market's supply APY; for hINJ, yINJ and fhINJ it includes their staking or farm yield, or shows '–' without it. -->
{#snippet supplyApy(m: LendMarket)}
	{@const full = supplyYield(m)}
	{@const more = extraAprs?.[m.denom]}
	{#if full !== undefined}
		<span title={more === undefined ? undefined : `${fmtPct(m.supplyApy)} interest + ${fmtPct(more)} ${m.denom === FHINJ_DENOM ? 'farm' : 'staking'}`}>{fmtPct(full)}</span>
	{:else if aprLoading}
		<span class="skeleton inline-block h-3.5 w-10 rounded align-middle" aria-label="Loading"></span>
	{:else}
		<span class="text-foreground" title={NO_EXTRA}>–</span>
	{/if}
{/snippet}

<!-- How much of what is supplied is lent out. -->
{#snippet borrowedBar()}
	<span class="text-muted-foreground flex items-baseline gap-1.5 text-xs tracking-normal" title="Of what is supplied">
		<Meter value={borrowedShare} label="Share of what is supplied" size="sm" class="w-10 self-center" />
		{fmtPct(borrowedShare, 0)}
	</span>
{/snippet}

<!-- With a position, the market's own size moves to the Markets bar. -->
{#snippet marketSize()}
	<span class="text-muted-foreground text-xs tabular-nums">{fmtUsd(totals.supplied, { compact: true })} supplied, {fmtUsd(totals.borrowed, { compact: true })} borrowed</span>
{/snippet}

<svelte:head><title>Lend & Borrow · Injective Tools</title></svelte:head>

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title="Lend & Borrow" subtitle="Hydro" />
	<div class="flex flex-col gap-3">
		{#if account?.isLiquidating}
			<Notice tone="destructive">Your account is being liquidated: collateral is being sold to repay your loans.</Notice>
		{:else if data && !data.liquidationActive}
			<Notice tone="warning">
				Liquidations are off: losses can fall on lenders.
				<InfoTip
					text="Hydro switches liquidations on only now and then, by hand, so loans under water can stay open and their losses fall on lenders. Borrowers: they can be switched on at any time."
					label="About liquidations"
				/>
			</Notice>
		{/if}

		{#if mine.error && !account && address}
			<Section title="Your positions">
				<LoadError what="your positions" error={mine.error} onretry={() => void mine.refresh()} />
			</Section>
		{/if}

		{#if account && hasPosition && data}
			<Overview {account} {marketOf} {supplyYield} />
			<Positions {account} {marketOf} {supplyApy} onopen={open} />
		{:else if accountPending}
			<!-- The shape of the account's box while it loads. -->
			<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip md:grid-cols-3" aria-busy="true" aria-label="Loading">
				{#each ['Net worth here', 'Health', 'Interest'] as label (label)}<BigStat {label}><span class="block h-9"></span></BigStat>{/each}
			</div>
		{:else if data || !market.error}
			<!-- When the markets can't be read, their box says so once, for these figures too. -->
			<Stats>
				{@const loading = !data && !market.error}
				<Stat label="Supplied" value={data ? fmtUsd(totals.supplied, { compact: true }) : '–'} {loading} />
				<Stat label="Borrowed" value={data ? fmtUsd(totals.borrowed, { compact: true }) : '–'} {loading} beside={data ? borrowedBar : undefined} />
				<Stat label="Available to borrow" info="What the pools can still lend, within each one's limit." value={data ? fmtUsd(totals.borrowable, { compact: true }) : '–'} {loading} />
				<Stat
					label="Best supply rate"
					value={best ? fmtPct(best.apy) : '–'}
					tone={best ? 'long' : 'default'}
					beside={best?.market.symbol}
					loading={loading || (!best && aprLoading)}
				/>
			</Stats>
		{/if}

		<Markets
			markets={data ? markets : undefined}
			error={market.error}
			onretry={() => void market.refresh()}
			models={models.value}
			{supplyApy}
			{ltvHint}
			extraYield={EXTRA_YIELD}
			totals={hasPosition && data ? marketSize : undefined}
			onopen={open}
		/>
	</div>
</div>

{#if modalMarket}
	<ActionModal
		bind:open={modalOpen}
		bind:action={modalAction}
		market={modalMarket}
		model={models.value?.[modalMarket.denom]}
		supplyApy={supplyYield(modalMarket)}
		supplyApyLoading={aprLoading}
		extraApr={EXTRA_YIELD.has(modalMarket.denom) ? extraAprs?.[modalMarket.denom] : 0}
		{account}
		onDone={changed}
	/>
{/if}
