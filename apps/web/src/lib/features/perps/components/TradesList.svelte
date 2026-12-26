<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import LoadError from '$lib/components/LoadError.svelte'
	import { fmtClock, fmtExactTime } from '$lib/dates'
	import { tickDecimals } from '$lib/features/trade/math'
	import { ms } from '$lib/motion'
	import { poll, withTimeout } from '$lib/poll'
	import type { PerpMarket } from '../markets'
	import { fixed, size } from '../text'
	import { fetchMarketTrades, type MarketTrade } from '../trades'

	// The market's latest trades, read every 3 s while this shows: price in its side's colour, size, time with seconds.
	// New ones slide in at the top, lit for a moment; the list holds still while the pointer is on it.
	// Props: market, onstatus?(ok) (whether the last read worked, for the status bar).
	let { market, onstatus }: { market: PerpMarket; onstatus?: (ok: boolean) => void } = $props()

	let trades = $state.raw<{ id: string; list: MarketTrade[] }>()
	let error = $state('')
	let attempt = $state(0)
	let held = $state(false)
	/** What came while the pointer held the list. */
	let waiting: MarketTrade[] | undefined
	/** Trades seen before the last read: what's new lights up. */
	let seen = new Set<string>()
	let fresh = $state(new Set<string>())

	function show(list: MarketTrade[]) {
		const first = trades?.id !== market.id
		fresh = first ? new Set() : new Set(list.filter((t) => !seen.has(t.id)).map((t) => t.id))
		seen = new Set(list.map((t) => t.id))
		trades = { id: market.id, list }
	}

	$effect(() => {
		const m = market
		void attempt
		error = ''
		let alive = true
		const stop = poll(async () => {
			try {
				const list = await withTimeout(fetchMarketTrades(m), 10_000)
				if (!alive) return
				error = ''
				onstatus?.(true)
				if (held && trades?.id === m.id) waiting = list
				else show(list)
			} catch (err) {
				if (!alive) return
				error = err instanceof Error ? err.message : 'The request failed.'
				onstatus?.(false)
			}
		}, 3000)
		return () => {
			alive = false
			stop()
		}
	})

	function release() {
		held = false
		if (waiting) show(waiting)
		waiting = undefined
	}

	const list = $derived(trades?.id === market.id ? trades.list : undefined)
	const decimals = $derived(tickDecimals(market.priceTick))
	const sizeDecimals = $derived(tickDecimals(market.quantityTick))
</script>

<div class="flex h-full min-h-0 flex-col">
	<div class="text-muted-foreground grid h-6 shrink-0 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11px]">
		<span class="text-left">Price</span>
		<span>Size</span>
		<span>Time</span>
	</div>
	{#if error && !list}
		<LoadError what="the trades" {error} onretry={() => attempt++} class="flex-1 justify-center" />
	{:else if !list}
		{#each { length: 10 } as _, i (i)}<div class="flex h-5 items-center px-3"><span class="skeleton h-2.5 w-full rounded-sm"></span></div>{/each}
	{:else if !list.length}
		<p class="text-muted-foreground flex flex-1 items-center justify-center text-xs">No trades yet</p>
	{:else}
		<ol class="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label="Latest trades" onpointerenter={() => (held = true)} onpointerleave={release}>
			{#each list as t (t.id)}
				<li
					class={['grid h-5 grid-cols-[1fr_1fr_1fr] items-center px-3 text-right text-[11.5px] tabular-nums', fresh.has(t.id) && 'arrive']}
					animate:flip={{ duration: ms(250) }}
					in:fade={{ duration: ms(150) }}
				>
					<span class={['text-left', t.isBuy ? 'text-long' : 'text-short']} title={t.rfq ? 'Filled through RFQ' : undefined}>{fixed(t.price.toNumber(), decimals)}</span>
					<span>{size(t.quantity.toNumber(), sizeDecimals)}</span>
					<span class="text-muted-foreground" title={fmtExactTime(t.at)}>{fmtClock(t.at)}</span>
				</li>
			{/each}
		</ol>
	{/if}
</div>
