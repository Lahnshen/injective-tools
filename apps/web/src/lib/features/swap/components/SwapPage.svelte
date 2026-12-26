<script lang="ts">
	import StockIcon from '$lib/icons/stock-line.svelte'
	import { tick } from 'svelte'
	import { fly } from 'svelte/transition'
	import { MediaQuery } from 'svelte/reactivity'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import { Button } from '$lib/components/ui/button'
	import { USDC_DENOM } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import { tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { normalizeDenom } from '../forms'
	import SwapForm from './SwapForm.svelte'
	import TokenCard from './TokenCard.svelte'
	import type PairChartComponent from './PairChart.svelte'
	import type SpotOrdersComponent from './SpotOrders.svelte'

	// The swap page. From 1024px the chart is open by default (the choice is kept): the pair's chart on the left with the two
	// token cards under it and the account's orders below, the form on the right. Closed, or narrower: one column, the form,
	// the cards, the orders. The same elements move between the two layouts, so the form keeps what was typed and glides to
	// its new place. The chart and the orders are loaded with import(): they bring lightweight-charts and sdk-ts.

	const CHART_KEY = 'swap:chart'
	const GLIDE_MS = 200

	let fromDenom = $state('inj')
	let toDenom = $state(USDC_DENOM)
	let tab = $state<'market' | 'limit'>('market')
	let signing = $state(false)
	let ordersReload = $state(0)

	const tokenFor = (denom: string): Token => tokens.byDenom[denom] ?? tokenOf(normalizeDenom(denom))
	const from = $derived(tokenFor(fromDenom))
	const to = $derived(tokenFor(toDenom))

	// --- The chart: open or not (from 1024px only), and what it shows ---

	const desk = new MediaQuery('(min-width: 64rem)')
	let chartChosen = $state(readChoice())
	const open = $derived(desk.current && chartChosen)
	/** 'pair' or a token's denom; back to the pair when that token leaves the form. */
	let view = $state('pair')
	$effect(() => {
		if (view !== 'pair' && view !== from.denom && view !== to.denom) view = 'pair'
	})

	function readChoice(): boolean {
		try {
			return localStorage.getItem(CHART_KEY) !== '0'
		} catch {
			return true
		}
	}
	function saveChoice(value: boolean) {
		try {
			localStorage.setItem(CHART_KEY, value ? '1' : '0')
		} catch {
			// Storage can be off (a private window): the choice holds until the page closes.
		}
	}

	let formBox = $state<HTMLElement>()
	let cardsBox = $state<HTMLElement>()
	/** Opens or closes the chart; the form and the cards glide from where they were to their new place. */
	async function setChart(value: boolean) {
		const boxes = [formBox, cardsBox].filter((el): el is HTMLElement => !!el)
		const before = boxes.map((el) => el.getBoundingClientRect())
		chartChosen = value
		saveChoice(value)
		await tick()
		const duration = ms(GLIDE_MS)
		if (!duration) return
		boxes.forEach((el, i) => {
			const [a, b] = [before[i]!, el.getBoundingClientRect()]
			const [dx, dy] = [a.left - b.left, a.top - b.top]
			if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: 'ease-out' })
		})
	}

	function show(denom: string) {
		view = denom
		if (!open) void setChart(true)
	}

	let PairChart = $state.raw<typeof PairChartComponent>()
	let SpotOrders = $state.raw<typeof SpotOrdersComponent>()
	$effect(() => {
		if (open && !PairChart) import('./PairChart.svelte').then((m) => (PairChart = m.default), () => {})
	})
	$effect(() => {
		if (wallet.injectiveAddress && !SpotOrders) import('./SpotOrders.svelte').then((m) => (SpotOrders = m.default), () => {})
	})
</script>

<svelte:head><title>Swap · Injective Tools</title></svelte:head>

<PageHeader title="Swap">
	{#snippet actions()}
		{#if desk.current}
			<Button variant="ghost" size="icon-sm" class={['text-muted-foreground', open && 'bg-foreground/[0.06] text-foreground']} aria-label="Chart" title={open ? 'Hide chart' : 'Show chart'} aria-pressed={open} onclick={() => setChart(!open)}>
				<StockIcon class="size-4" aria-hidden="true" />
			</Button>
		{/if}
	{/snippet}
</PageHeader>

<!-- One grid in both layouts: open, the chart, cards and orders on the left and the form on the right, beside all three;
     closed, a centred column. The form's column takes what the left one leaves over to the orders' row. -->
<div class={['mx-auto grid w-full gap-3', open ? 'max-w-7xl grid-cols-[minmax(0,1fr)_26rem] grid-rows-[auto_auto_1fr] items-start' : 'max-w-3xl grid-cols-1 justify-items-center']}>
	{#if open}
		<div class="col-start-1 row-start-1 min-w-0" in:fly={{ x: -12, duration: ms(GLIDE_MS) }}>
			{#if PairChart}
				<PairChart {from} {to} bind:view />
			{:else}
				<div class="surface flex h-[30rem] flex-col" aria-busy="true" aria-label="Loading chart">
					<div class="flex h-9 shrink-0 items-center border-b px-3"><span class="skeleton h-4 w-28 rounded"></span></div>
					<div class="flex h-12 shrink-0 items-center px-3"><span class="skeleton h-5 w-28 rounded"></span></div>
					<span class="skeleton mx-3 mt-9 mb-3 flex-1 rounded"></span>
				</div>
			{/if}
		</div>
	{/if}

	<div bind:this={formBox} class={open ? 'col-start-2 row-span-3 row-start-1 min-w-0' : 'w-full max-w-[27rem]'}>
		<SwapForm bind:fromDenom bind:toDenom bind:tab bind:signing bind:ordersReload />
	</div>

	<!-- Side by side where each keeps room for its line, else one above the other. -->
	<div bind:this={cardsBox} class={['@container min-w-0', open ? 'col-start-1 row-start-2' : 'w-full max-w-[27rem]']}>
		<div class="grid grid-cols-1 gap-3 @min-[44rem]:grid-cols-2">
			{#each [from, to] as t (t.denom)}
				<TokenCard token={t} active={open && view === t.denom} onshow={desk.current ? () => show(t.denom) : undefined} />
			{/each}
		</div>
	</div>

	{#if wallet.injectiveAddress && SpotOrders}
		<div class={open ? 'col-start-1 row-start-3 min-w-0' : 'w-full min-w-0'}>
			<SpotOrders address={wallet.injectiveAddress} reload={ordersReload} always={tab === 'limit'} />
		</div>
	{/if}
</div>
