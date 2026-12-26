<script lang="ts">
	import Change from '$lib/components/Change.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Section from '$lib/components/Section.svelte'
	import Spark from '$lib/components/charts/Spark.svelte'
	import { apiGet } from '$lib/api'
	import { fmtPct, fmtPrice } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { resource } from '$lib/resource.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { injNumber } from '../math'
	import { loadMarket, stake } from '../state.svelte'

	// The network's staking figures, a row each: how much INJ is staked, how many validators, inflation, the APR before
	// commission, community tax, block time, and INJ's price with its last 30 days.
	// Props: bonded? (say how much INJ is staked: not when the page's main figures do).
	let { bonded = true }: { bonded?: boolean } = $props()

	type History = { times: number[]; prices: Record<string, (number | null)[]> }
	const history = resource(
		() => 'stake:inj-30d',
		(signal) => apiGet<History>(`/tokens/history?denoms=${INJ_DENOM}&range=30d`, { signal }),
		{ every: 10 * 60_000 },
	)
	const prices = $derived(history.value?.prices[INJ_DENOM] ?? [])
	const first = $derived(prices.find((p) => p !== null))
	const price = $derived(tokens.prices[INJ_DENOM])
	const change = $derived(price && first ? price / first - 1 : undefined)

	const overview = $derived(stake.overview)
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
	const row = 'flex h-8 items-center justify-between gap-3 border-b px-3'
</script>

{#snippet skeleton(width: string)}<span class={['skeleton block h-3', width]}></span>{/snippet}

<Section title="The network" class="@container flex flex-col">
	{#if !overview && stake.marketError}
		<LoadError what="the network’s figures" error={stake.marketError} onretry={() => void loadMarket(true)} />
	{:else}
		<dl class="flex flex-1 flex-col">
			{#if bonded}
				<div class={row}>
					<dt class="text-muted-foreground shrink-0">INJ staked</dt>
					<dd class="flex min-w-0 items-center gap-2.5 tabular-nums">
						{#if overview}
							<Meter value={overview.bondedRatio} label="Share of all INJ staked" size="sm" class="w-16 @max-[19rem]:hidden" />
							<span class="whitespace-nowrap">{compact.format(injNumber(BigInt(overview.bondedTokens)))} <span class="text-muted-foreground">({fmtPct(overview.bondedRatio, 0)})</span></span>
						{:else}{@render skeleton('w-28')}{/if}
					</dd>
				</div>
			{/if}
			<div class={row}>
				<dt class="text-muted-foreground">Validators</dt>
				<dd class="tabular-nums">{#if stake.validators.length}{stake.validators.length} active{:else}{@render skeleton('w-14')}{/if}</dd>
			</div>
			<div class={row}>
				<dt class="text-muted-foreground">Inflation</dt>
				<dd class="tabular-nums">{#if overview}{fmtPct(overview.inflation)}{:else}{@render skeleton('w-12')}{/if}</dd>
			</div>
			<div class={row}>
				<dt class="text-muted-foreground flex items-center gap-1 whitespace-nowrap">APR before commission <InfoTip text="What staked INJ earns a year before the validator takes its commission: new INJ, less the community tax, shared by all the INJ staked." label="About the APR before commission" /></dt>
				<dd class="tabular-nums">{#if overview}{overview.nominal ? '≈' : ''}{fmtPct(overview.apr)}{:else}{@render skeleton('w-12')}{/if}</dd>
			</div>
			<div class={row}>
				<dt class="text-muted-foreground">Community tax</dt>
				<dd class="tabular-nums">{#if overview}{fmtPct(overview.communityTax, 0)}{:else}{@render skeleton('w-10')}{/if}</dd>
			</div>
			<div class={row}>
				<dt class="text-muted-foreground">Block time</dt>
				<dd class="tabular-nums" title={overview?.nominal ? 'Not measured right now: the chain’s nominal block time' : undefined}>
					{#if overview}{overview.nominal ? '≈' : ''}{(overview.blockTime ?? overview.nominalBlockTime).toFixed(2)}s{:else}{@render skeleton('w-10')}{/if}
				</dd>
			</div>
			<!-- The last row takes what's left of the box's height (it stands beside the taller projection): the price, and its
			     30 days drawn under it. -->
			<div class="grid flex-1 grid-cols-[auto_1fr] grid-rows-[auto_minmax(3rem,1fr)] gap-x-3 gap-y-2 px-3 pt-2 pb-3">
				<dt class="text-muted-foreground">INJ price</dt>
				<dd class="flex items-center justify-end gap-2 tabular-nums">
					{#if price}
						<span>${fmtPrice(price)}</span>
						<span class="text-muted-foreground flex items-center gap-1 text-xs"><Change value={change} class="text-xs" /> 30d</span>
					{:else}{@render skeleton('w-12')}{/if}
				</dd>
				<dd class="relative col-span-2">
					{#if history.value}<Spark values={[...prices, price ?? null]} fill height={48} area label="INJ price, last 30 days" class="absolute inset-0 h-full" />{:else if !history.error}<span class="skeleton absolute inset-0"></span>{/if}
				</dd>
			</div>
		</dl>
	{/if}
</Section>
