<script lang="ts">
	// One meme coin: its figures, the market-cap chart, its trades, holders and what it is, with the Buy/Sell panel and how
	// far it is from graduating at the right; from /api/memes/launch/:id (every 10 s), its candles (every 30 s) and, on that
	// tab, its holders (every 30 s). Trades go straight to the launchpad's curve (features/memes/curves.ts). A link that
	// names the coin by its token (/memes/0x…, /memes/erc20:0x…) is sent on to the coin's own page.
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import GlobalIcon from '$lib/icons/global-line.svelte'
	import TelegramIcon from '$lib/icons/telegram-line.svelte'
	import XIcon from '$lib/icons/twitter-x-line.svelte'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import { ApiError } from '$lib/api'
	import Card from '$lib/components/Card.svelte'
	import Change from '$lib/components/Change.svelte'
	import Chart, { type Candle, type UTCTimestamp } from '$lib/components/Chart.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtAmount, fmtPct, fmtPrice, fmtUsd } from '$lib/format'
	import CoinAbout from '$lib/features/memes/CoinAbout.svelte'
	import CoinHolders from '$lib/features/memes/CoinHolders.svelte'
	import CoinTrades from '$lib/features/memes/CoinTrades.svelte'
	import { curveFor } from '$lib/features/memes/curves'
	import { loadCandles, loadHolders, loadLaunch } from '$lib/features/memes/data'
	import { topTenShare, tradedToday } from '$lib/features/memes/list'
	import MemeAvatar from '$lib/features/memes/MemeAvatar.svelte'
	import { fmtMcap, progressLabel, safeUrl, tokenInId } from '$lib/features/memes/text'
	import TradePanel from '$lib/features/memes/TradePanel.svelte'
	import { LAUNCHPAD_NAME, type CandleInterval, type MemeLaunchDetail, type MemeTrade } from '$lib/features/memes/types'
	import { poll } from '$lib/poll'
	import { resource } from '$lib/resource.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'

	const INTERVALS = (['1m', '5m', '15m', '1h', '4h', '1d'] satisfies CandleInterval[]).map((v) => ({ value: v, label: v }))
	/** Every launch on both launchpads mints 1B tokens, so market cap = price × 1e9. */
	const SUPPLY = 1e9
	/** Fewer candles than this read better as a line. */
	const FEW_CANDLES = 5
	/** How long the user's own trade is listed before the API has it (sprout's indexer and the node's logs lag a few seconds). */
	const OWN_TRADE_MS = 3 * 60_000
	/** Market cap on the chart's axis: 7.5K, 551, 1.24M. */
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 4 })
	const fmtCap = (v: number) => compact.format(v)
	const external = { target: '_blank', rel: 'noopener noreferrer nofollow' }
	const BACK = { href: '/memes', label: 'Meme coins' }
	const TABS = [
		{ value: 'trades', label: 'Trades' },
		{ value: 'holders', label: 'Holders' },
		{ value: 'about', label: 'About' },
	]
	const GRADUATING: Record<MemeLaunchDetail['launchpad'], string> = {
		sprout: 'When the curve has raised its target, the coin graduates: what it raised and the tokens left go into a Choice pool, and it trades there from then on.',
		runup: 'When the curve has raised its target, the coin graduates in place: most of what it raised stays in its pool, the rest funds the treasury, and it keeps trading here.',
	}

	const param = $derived(page.params.id ?? '')
	/** The launch id to load: the route's, unless it names a token (then it's resolved first). */
	const id = $derived(tokenInId(param) ? '' : param)
	let launch = $state<MemeLaunchDetail>()
	let error = $state('')
	let notFound = $state(false)
	let now = $state(Date.now())
	/** The user's confirmed trades on this coin, shown until the API lists them. */
	let mine = $state<MemeTrade[]>([])
	let resolveAttempt = $state(0)
	let tab = $state('trades')
	let kind = $state<'candles' | 'line'>('candles')

	// /memes/0x… and /memes/erc20:0x…: the token's launch, found by the venue lookup the trade panel uses too.
	$effect(() => {
		const token = tokenInId(param)
		void resolveAttempt
		if (!token) return
		launch = undefined
		notFound = false
		error = ''
		let stale = false
		curveFor(token).then(
			(venue) => {
				if (stale) return
				if (venue) void goto(`/memes/${venue.launchId}`, { replace: true })
				else notFound = true
			},
			(err) => !stale && (error = err instanceof Error ? err.message : 'Could not look this coin up.'),
		)
		return () => {
			stale = true
		}
	})

	async function load(target: string) {
		try {
			const next = await loadLaunch(target)
			if (target !== id) return
			launch = next
			now = Date.now()
			error = ''
		} catch (err) {
			if (target !== id) return
			if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound = true
			// A failed refresh keeps showing the last answer; only a first load shows the error.
			else if (!launch) error = err instanceof Error ? err.message : 'Could not load this coin.'
		}
	}

	$effect(() => {
		const target = id
		if (!target) return
		launch = undefined
		error = ''
		notFound = false
		mine = []
		tab = 'trades'
		kind = 'candles'
		return poll(() => load(target), 10_000)
	})

	const holders = resource(
		() => (id && tab === 'holders' ? `memes:holders:${id}` : undefined),
		(signal) => loadHolders(id, signal),
		{ every: 30_000 },
	)
	const topTen = $derived(holders.value ? topTenShare(holders.value.holders) : undefined)

	/** The chart shows market cap in the quote asset (a price like 0.0000000043 says less), with what traded in the quote. */
	async function marketCaps(interval: string): Promise<Candle[]> {
		const candles = (await loadCandles(id, interval as CandleInterval)).map((c) => ({
			time: c.time as UTCTimestamp,
			open: Number(c.open) * SUPPLY,
			high: Number(c.high) * SUPPLY,
			low: Number(c.low) * SUPPLY,
			close: Number(c.close) * SUPPLY,
			volume: Number(c.volume),
		}))
		kind = candles.length < FEW_CANDLES ? 'line' : 'candles'
		return candles
	}

	function retry() {
		error = ''
		if (tokenInId(param)) resolveAttempt++
		else void load(id)
	}

	function traded(trade: MemeTrade) {
		mine = [trade, ...mine]
		now = Date.now()
		// The API caches a coin for 10 s and its sources index trades within seconds: look again soon.
		void load(id)
		setTimeout(() => void load(id), 5_000)
	}

	/** The API's trades, after the user's own ones it doesn't list yet. */
	const trades = $derived.by(() => {
		const known = launch?.trades ?? []
		const listed = new Set(known.map((t) => t.txHash.toLowerCase()))
		const pending = mine.filter((t) => !listed.has(t.txHash.toLowerCase()) && now - t.time * 1000 < OWN_TRADE_MS)
		return [...pending, ...known]
	})
	const links = $derived(
		[
			{ url: launch?.links?.website, label: 'Website', Icon: GlobalIcon },
			{ url: launch?.links?.twitter, label: 'X', Icon: XIcon },
			{ url: launch?.links?.telegram, label: 'Telegram', Icon: TelegramIcon },
		].flatMap((l) => (safeUrl(l.url) ? [{ ...l, href: l.url! }] : [])),
	)
	/** Quote amounts: a few wei read "<0.01" rather than fmtAmount's long floor. */
	const quoteAmount = (v: string) => (Number(v) > 0 && Number(v) < 0.01 ? '<0.01' : fmtAmount(v, 2))
	const priceKnown = $derived(!!launch && Number(launch.price) > 0)
	const raisedShare = $derived(launch?.raised && Number(launch.raised.target) > 0 ? Math.min(1, Number(launch.raised.current) / Number(launch.raised.target)) : 0)
	/** The chart opens on 15-minute candles for a coin that traded today, on daily ones for a quiet coin. */
	const startInterval = $derived(launch && tradedToday(launch, now) ? '15m' : '1d')
</script>

<svelte:head><title>{launch ? `${launch.symbol} (${launch.name})` : 'Meme coin'} · Injective Tools</title></svelte:head>

{#snippet loadingLead()}<span class="skeleton size-5 shrink-0 rounded-sm"></span>{/snippet}
{#snippet lead()}<MemeAvatar image={launch?.image} class="size-5 rounded-sm" eager />{/snippet}
{#snippet actions()}
	{#if launch}
		<div class="flex items-center gap-1 max-sm:flex-wrap">
			{#each links as l (l.label)}
				<Button href={l.href} {...external} variant="ghost" size="icon-sm" aria-label={l.label} title={l.label}><l.Icon /></Button>
			{/each}
			<Button href={launch.siteUrl} {...external} variant="outline" size="sm" class="ml-1">View on {LAUNCHPAD_NAME[launch.launchpad]}<ArrowUpRightIcon /></Button>
		</div>
	{/if}
{/snippet}
{#snippet change()}<Change value={launch?.change24h} class="text-xs tracking-normal" />{/snippet}

<!-- One header for every state, so the bar never goes blank between them. -->
<PageHeader
	title={launch?.symbol ?? (notFound || error ? 'Meme coin' : '')}
	subtitle={launch && launch.name.toLowerCase() !== launch.symbol.toLowerCase() ? launch.name : undefined}
	back={BACK}
	lead={launch ? lead : notFound || error ? undefined : loadingLead}
	actions={launch ? actions : undefined}
/>

<div class="mx-auto w-full max-w-7xl">
	{#if notFound}
		<div class="surface">
			<EmptyState title="Coin not found">
				{#snippet action()}<Button href="/memes" variant="outline" size="sm">All meme coins</Button>{/snippet}
			</EmptyState>
		</div>
	{:else if error}
		<div class="surface"><LoadError what="this coin" {error} onretry={retry} /></div>
	{:else if !launch}
		<!-- The page's boxes, shimmering. -->
		<div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_21rem]" aria-busy="true" aria-label="Loading">
			<div class="flex min-w-0 flex-col gap-3">
				<Stats>
					{#each ['Price', 'Market cap', 'Raised', 'Holders'] as label (label)}<Stat {label} value="" loading />{/each}
				</Stats>
				<div class="surface h-[22rem] p-3"><span class="skeleton block size-full rounded-md"></span></div>
			</div>
			<div class="surface flex flex-col gap-1 self-start p-1">
				<span class="skeleton h-8 rounded-md"></span><span class="skeleton h-25 rounded-md"></span><span class="skeleton h-25 rounded-md"></span><span class="skeleton h-9 rounded-md"></span>
			</div>
		</div>
	{:else}
		<div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_auto_1fr]">
			{#if launch.warning}
				<Notice tone="destructive" class="lg:col-start-1"><span role="alert">{launch.warning.text} Check the address before you buy.</span></Notice>
			{/if}

			<Stats class="lg:col-start-1">
				<Stat
					label="Price"
					value={launch.priceUsd !== undefined ? `$${fmtPrice(launch.priceUsd)}` : '–'}
					title={priceKnown ? `${fmtPrice(Number(launch.price))} ${launch.quote.symbol}` : 'Price unavailable'}
					beside={launch.change24h !== undefined ? change : undefined}
					live
				/>
				<Stat label="Market cap" value={fmtMcap(launch.mcapUsd)} live />
				{#if launch.raised}
					<Stat label="Raised" value="{quoteAmount(launch.raised.current)} {launch.quote.symbol}" title="{launch.raised.current} {launch.quote.symbol}" live />
				{/if}
				{#if (launch.volume24hUsd ?? 0) > 0}<Stat label="24h volume" value={fmtUsd(launch.volume24hUsd, { compact: true })} live />{/if}
				{#if launch.holders !== undefined}<Stat label="Holders" value={launch.holders.toLocaleString('en-US')} live />{/if}
			</Stats>

			<div class="surface min-w-0 overflow-clip lg:col-start-1">
				<Chart
					source={id}
					load={marketCaps}
					intervals={INTERVALS}
					start={startInterval}
					label="Market cap chart"
					title="Market cap, {launch.quote.symbol}"
					every={30_000}
					formatPrice={fmtCap}
					bind:kind
					class="h-[22rem]"
				/>
				{#if launch.launchpad === 'sprout' && launch.phase === 'graduated'}
					<p class="text-muted-foreground border-t px-3 py-2.5 text-xs">Chart and trades cover its curve; it now trades on Choice.</p>
				{/if}
			</div>

			<!-- At the right on a wide screen, sticky; on a phone between the chart and the tabs. -->
			<aside aria-label="Trade" class="flex min-w-0 flex-col gap-3 lg:sticky lg:top-14 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:self-start">
				<TradePanel {launch} onTraded={traded} />
				{#if launch.phase === 'curve' && launch.raised}
					<Card title="To graduation" info={GRADUATING[launch.launchpad]} bodyClass="flex flex-col gap-2 pb-2.5">
						<Meter value={raisedShare} label="Raised toward graduation" size="lg" />
						<p class="flex items-baseline justify-between gap-3 leading-4 tabular-nums">
							<span>{quoteAmount(launch.raised.current)} {launch.quote.symbol} <span class="text-muted-foreground">of {fmtAmount(launch.raised.target, 2)} {launch.quote.symbol}</span></span>
							<span class="text-muted-foreground text-xs">{progressLabel({ phase: 'curve', progressPct: raisedShare * 100 })}</span>
						</p>
					</Card>
				{:else if launch.graduatedTo === 'in-place'}
					<!-- A coin that went to Choice says so in the trade panel already. -->
					<Card title="Graduated" info={GRADUATING[launch.launchpad]} bodyClass="py-2.5">
						<p class="text-muted-foreground leading-4">It trades in its own pool now, here as before.</p>
					</Card>
				{/if}
			</aside>

			<Section class="min-w-0 self-start lg:col-start-1">
				{#snippet header()}
					<SegmentedTabs bind:value={tab} options={TABS} label="Show" size="text" />
				{/snippet}
				{#snippet actions()}
					{#if tab === 'holders' && topTen !== undefined}
						<span class="text-muted-foreground flex items-center gap-1 text-xs tabular-nums">
							Top 10 hold {fmtPct(topTen, topTen < 0.1 ? 2 : 1)}<InfoTip text="What the ten biggest holders keep, the curve and the pool left out." />
						</span>
					{/if}
				{/snippet}
				{#if tab === 'trades'}
					<CoinTrades {launch} {trades} {now} you={wallet.evmAddress} onretry={launch.trades ? undefined : () => load(id)} />
				{:else if tab === 'holders'}
					<CoinHolders holders={holders.value?.holders} missing={holders.value?.missing} error={holders.error} onretry={() => holders.refresh()} />
				{:else}
					<CoinAbout {launch} />
				{/if}
			</Section>
		</div>
	{/if}
</div>
