<script lang="ts">
	// Trading: volume a day, perps and spot stacked (the last 24 hours as the figure, open interest under it), and the
	// markets with the most volume in the last 24 hours, perps and spot together. A perp opens on Perps, a spot market on
	// Swap with its pair.
	// Props: trading (its answer), error + onretry, range.
	import BarList from '$lib/components/charts/BarList.svelte'
	import ChartCard from '$lib/components/charts/ChartCard.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import { fetchMarkets } from '$lib/features/rfq/markets'
	import { fmtUsd } from '$lib/format'
	import { resource } from '$lib/resource.svelte'
	import { tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { perpUrl, spotUrl } from '../../trade/links'
	import FooterFigures from './FooterFigures.svelte'
	import { lastDays, period, type Range } from './ranges'
	import type { TopMarket, Trading } from './types'
	import { signed } from './words'

	interface Props {
		trading: Trading | undefined
		error: string
		onretry: () => void
		range: Range
	}
	let { trading, error, onretry, range }: Props = $props()

	// As many as fill the box beside the volume chart.
	const TOP = 13
	const compact = (v: number) => fmtUsd(v, { compact: true })
	const failed = $derived(trading ? undefined : error || undefined)

	/** The days either kind traded, lined up: a day one of them lacks counts as nothing for it. */
	const days = $derived.by(() => {
		if (!trading) return { times: [] as number[], perps: [] as (number | null)[], spot: [] as (number | null)[] }
		const perps = new Map(trading.perps.history)
		const spot = new Map(trading.spot.history)
		const times = lastDays([...new Set([...perps.keys(), ...spot.keys()])].sort((a, b) => a - b), range)
		return { times, perps: times.map((t) => perps.get(t) ?? null), spot: times.map((t) => spot.get(t) ?? null) }
	})

	/** A listed token's logo and denom by its symbol, for perps (whose markets name only a ticker) and quote tokens. */
	const bySymbol = $derived(new Map(tokens.list.filter((t) => t.verified).reverse().map((t) => [t.symbol.toUpperCase(), t])))
	const sides = (ticker: string) => ticker.replace(/\s+PERP$/i, '').split('/')

	/** Perps' logos by market, from TrueCurrent's list: most of what they trade isn't a token here. */
	const logos = resource(
		() => 'explorer:perp-logos',
		async (signal) => new Map((await fetchMarkets({ signal })).map((m) => [m.id, m.logo])),
	)
	const coin = (m: TopMarket, symbol: string): Token => ({ denom: `perp:${symbol}`, symbol, name: symbol, decimals: 0, logo: logos.value?.get(m.id), kind: 'other', verified: true, sources: [] })

	function item(m: TopMarket, perp: boolean) {
		const [base, quote] = sides(m.ticker)
		const token = m.denom ? tokenOf(m.denom) : (bySymbol.get(base.toUpperCase()) ?? coin(m, base))
		const quoteDenom = bySymbol.get((quote ?? '').toUpperCase())?.denom
		// A spot pair whose quote token isn't listed by its symbol: the old trade link, which finds the pair on the chain.
		const href = perp ? perpUrl(m.id) : m.denom && quoteDenom ? spotUrl(m.denom, quoteDenom) : `/trade?m=${m.id}`
		return { id: m.id, label: m.ticker, value: m.volume, sub: signed(m.change), href, token }
	}
	const top = $derived(
		trading
			? [...trading.perps.top.map((m) => item(m, true)), ...trading.spot.top.map((m) => item(m, false))].sort((a, b) => b.value - a.value).slice(0, TOP)
			: [],
	)
</script>

<div class="grid gap-3 lg:grid-cols-3 lg:[&>:first-child]:col-span-2">
	<ChartCard
		title="Volume"
		info="Trades on Injective’s order books, in US dollars."
		value={trading ? compact(trading.perps.day + trading.spot.day) : '–'}
		period={trading ? `Last 24 hours, ${period(days.times.length)} below` : ''}
		times={days.times}
		series={[
			{ id: 'perps', label: 'Perps', values: days.perps },
			{ id: 'spot', label: 'Spot', values: days.spot },
		]}
		kind="bars"
		height={220}
		format={compact}
		loading={!trading && !failed}
		error={failed}
		{onretry}
	>
		{#snippet footer()}
			<FooterFigures
				items={[
					{ label: 'Perps 24h', value: trading ? compact(trading.perps.day) : failed ? '–' : '' },
					{ label: 'Spot 24h', value: trading ? compact(trading.spot.day) : failed ? '–' : '' },
					{ label: 'Open interest', value: trading ? (trading.perps.openInterest === undefined ? '–' : compact(trading.perps.openInterest)) : failed ? '–' : '' },
				]}
			/>
		{/snippet}
	</ChartCard>
	<Section title="Top markets" info="The most traded in the last 24 hours, with the price’s change." class="flex flex-col">
		{#if failed}
			<LoadError what="the markets" error={failed} {onretry} class="h-[232px]" />
		{:else if trading}
			<BarList items={top} label="Top markets by volume" format={compact} />
		{:else}
			<ul class="flex flex-1 flex-col py-1" aria-hidden="true">
				{#each { length: TOP }, i (i)}
					<li class="flex min-h-7 flex-1 items-center justify-between px-3"><span class="skeleton h-3 w-28"></span><span class="skeleton h-3 w-12"></span></li>
				{/each}
			</ul>
		{/if}
	</Section>
</div>
