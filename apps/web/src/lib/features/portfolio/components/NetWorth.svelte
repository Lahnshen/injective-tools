<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import Change from '$lib/components/Change.svelte'
	import TimeChart from '$lib/components/charts/TimeChart.svelte'
	import Figure from '$lib/components/Figure.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtDay, fmtDayTime } from '$lib/dates'
	import { fmtPct, fmtUsd } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { resource } from '$lib/resource.svelte'
	import { cn } from '$lib/utils'
	import type { Account } from '../address'
	import { changeOf, topDenoms, worthOverTime, type Piece, type PriceHistory } from '../history'
	import { loadHistory, type Range } from '../prices'

	// Net worth, the page's one big number, and how it went over a range: what is held now, at the prices of then. The
	// figure follows the pointer on the chart. Under it: the range, or what isn't counted. On a phone the account's
	// addresses stand under it (wider, they're in the page's bar).
	// Props: account, total (USD; undefined until the wallet is in), pieces (piecesOf()), pending (sections still loading),
	// unpriced (holdings without a price), failed (what didn't load, so isn't counted), walletError (why the wallet didn't
	// load), class?.
	interface Props {
		account: Account
		total: number | undefined
		pieces: Piece[]
		pending: boolean
		unpriced: number
		failed: string[]
		walletError?: string
		class?: string
	}
	let { account, total, pieces, pending, unpriced, failed, walletError = '', class: className = '' }: Props = $props()

	const RANGES: { value: Range; label: string; period: string }[] = [
		{ value: '1d', label: '24H', period: '24 hours' },
		{ value: '7d', label: '7D', period: '7 days' },
		{ value: '30d', label: '30D', period: '30 days' },
		{ value: '90d', label: '90D', period: '90 days' },
		{ value: '1y', label: '1Y', period: '1 year' },
	]
	const RANGE_KEY = 'portfolio-range'
	const INFO = 'What you hold now, at the prices of then. Transfers and trades in between aren’t counted.'

	function storedRange(): Range {
		try {
			const saved = localStorage.getItem(RANGE_KEY)
			return RANGES.find((r) => r.value === saved)?.value ?? '7d'
		} catch {
			return '7d'
		}
	}
	let range = $state<Range>(storedRange())
	function choose(next: string) {
		try {
			localStorage.setItem(RANGE_KEY, next)
		} catch {
			// Storage blocked: the range lasts for this visit.
		}
	}

	// The history of the tokens worth most; with no token at all (only dollars), INJ's gives the times.
	const denoms = $derived(pieces.length ? topDenoms(pieces) : [])
	const key = $derived(pieces.length ? `${range}|${[...(denoms.length ? denoms : [INJ_DENOM])].sort().join(',')}` : undefined)
	const history = resource(
		() => key,
		(signal) => loadHistory(denoms.length ? denoms : [INJ_DENOM], range, signal),
	)
	// Another range or another set of tokens keeps the last chart, faded, until the new one is in.
	let shown = $state.raw<(PriceHistory & { range: Range }) | undefined>()
	$effect(() => {
		if (history.value) shown = history.value
	})

	const worth = $derived(shown ? worthOverTime(pieces, shown) : undefined)
	const values = $derived(worth?.values ?? [])
	const times = $derived(shown?.times ?? [])
	const current = $derived(shown?.range === range)

	let at = $state<number | undefined>()
	const hovered = $derived(at !== undefined && at < values.length ? at : undefined)
	const change = $derived(current || hovered !== undefined ? changeOf(values, hovered) : undefined)
	const figure = $derived(hovered !== undefined ? values[hovered] : total)
	const period = $derived(RANGES.find((r) => r.value === range)!.period)
	const hoveredTime = $derived(hovered === undefined ? undefined : (shown?.range === '1d' || shown?.range === '7d' ? fmtDayTime : fmtDay)(times[hovered]!))

	const uncoveredNote = $derived(
		worth && worth.gross > 0 && worth.uncovered > worth.gross / 3
			? ` ${fmtUsd(worth.uncovered)} (${fmtPct(worth.uncovered / worth.gross, 0)}) has no price history: it counts at today’s value all along.`
			: '',
	)

	const unavailable = $derived(total === undefined && !!walletError)
	const empty = $derived(total !== undefined && !pieces.length)
	const list = (titles: string[]) => (titles.length < 3 ? titles.join(' and ') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`)
	const signed = (usd: number) => `${usd > 0 ? '+' : usd < 0 ? '−' : ''}${fmtUsd(Math.abs(usd))}`
	/** What TimeChart adds to its plot's height: room for the top label and the times under it. */
	const CHART_EXTRA = 26
	let room = $state(0)
	const chip = 'bg-foreground/[0.05] h-6 rounded-sm pr-1 pl-2 text-xs'
</script>

<Section title="Net worth" info={INFO + uncoveredNote} class={cn('flex flex-col', className)}>
	{#snippet actions()}
		{#if !empty}<SegmentedTabs bind:value={range} options={RANGES} label="Net worth: range" size="sm" onchange={choose} />{/if}
	{/snippet}

	<div class="px-3 pt-2">
		<div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
			{#if unavailable}
				<p class="text-muted-foreground h-9 text-[30px] leading-9" title={walletError}>Unavailable</p>
			{:else if figure === undefined}
				<span class="flex h-9 items-center"><span class="skeleton h-7 w-48 rounded-sm"></span></span>
			{:else}
				<p class="h-9 truncate text-[30px] leading-9 tracking-[-0.02em] tabular-nums"><Figure value={fmtUsd(figure)} roll /></p>
				{#if change}
					<span class="flex items-center gap-1.5 text-xs tabular-nums">
						<Change value={change.pct} tinted />
						<span class={change.usd > 0 ? 'text-long' : change.usd < 0 ? 'text-short' : 'text-muted-foreground'}>{signed(change.usd)}</span>
					</span>
				{/if}
			{/if}
		</div>
		<p class="mt-0.5 flex h-4 items-center gap-1.5 truncate text-xs leading-4">
			{#if hoveredTime}
				<span class="text-muted-foreground tabular-nums">{hoveredTime}</span>
			{:else if unavailable}
				<!-- The tokens box says why, with Retry. -->
			{:else if failed.length}
				<span class="text-warning truncate">{list(failed)} didn’t load: not counted</span>
			{:else if pending}
				<span class="text-muted-foreground flex items-center gap-1.5"><Spinner class="size-3" />Adding positions…</span>
			{:else if unpriced}
				<span class="text-muted-foreground">{unpriced} without a price, not counted</span>
			{:else if !empty}
				<span class="text-muted-foreground">{period}</span>
			{/if}
		</p>
		<div class="mt-2 flex flex-wrap items-center gap-1.5 md:hidden">
			<Address address={account.injective} explorer class={chip} />
			<Address address={account.evm} class={chip} />
		</div>
	</div>

	{#if !empty && !unavailable}
		<!-- The chart fills what the row leaves (Allocation beside it may be taller), 180px at least. It sits on top of its
		     box, so its height never pushes the row taller. -->
		<div class="relative mx-3 mt-2 mb-3 min-h-[206px] flex-1" bind:clientHeight={room}>
			<div class="absolute inset-x-0 bottom-0">
				{#if history.error && !shown}
					<div class="flex h-[206px] items-center justify-center">
						<LoadError what="past prices" error={history.error} onretry={() => history.refresh()} />
					</div>
				{:else}
					<TimeChart
						label="Net worth"
						{times}
						series={[{ id: 'worth', label: 'Net worth', values }]}
						tone="change"
						height={Math.max(180, room - CHART_EXTRA)}
						loading={!shown || history.loading || total === undefined}
						bind:at
					/>
				{/if}
			</div>
		</div>
	{/if}
</Section>
