<script lang="ts">
	// The page's figures: the newest block and how long ago it came, the block time, transactions a second, today's
	// transactions against a usual day, every transaction ever (counting up at the chain's pace between answers, never
	// backwards), and INJ's price. Each comes from its own source: one that fails leaves its cell empty, not the row.
	// Props: live (the latest /stats/live answer), network, economy (their answers, undefined until there), failed (which
	// of the three failed with nothing to show: their cells say "–"), every (ms between live answers).
	import { untrack } from 'svelte'
	import Change from '$lib/components/Change.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import { fmtUsd } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { dayChange, keepDays } from '$lib/tokens/day.svelte'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { blockPath, height } from '../links'
	import { blockTime, peakPerSecond } from './block-list'
	import { useBlocks } from './feed.svelte'
	import { countAt, nextCount, type Count } from './count'
	import { ticking } from './now.svelte'
	import type { Economy, Live, Network } from './types'
	import { count } from './words'

	interface Props {
		live: Live | undefined
		network: Network | undefined
		economy: Economy | undefined
		failed: { live: boolean; network: boolean; economy: boolean }
		every: number
	}
	let { live, network, economy, failed, every }: Props = $props()

	const feed = useBlocks()
	const time = ticking(100)

	const newest = $derived(feed.blocks.at(-1))
	const pace = $derived(blockTime(feed.blocks))
	const known = $derived(Math.min(100, feed.blocks.length))
	// The peak is worked out once a second, not at every tick.
	const second = $derived(Math.floor(time.now / 1000))
	const peak = $derived(peakPerSecond(feed.blocks, second * 1000))

	let counter = $state.raw<Count>()
	$effect(() => {
		if (!live) return
		const { total, perSecond } = live
		counter = nextCount(untrack(() => counter), total, perSecond, Date.now(), every)
	})
	const total = $derived(counter ? countAt(counter, time.now) : undefined)

	const today = $derived(network?.today)

	keepDays(() => [INJ_DENOM])
	const price = $derived(tokens.prices[INJ_DENOM] ?? economy?.inj.price)
	const change = $derived(dayChange(INJ_DENOM))
	const ago = (ms: number) => `${(Math.max(0, time.now - ms) / 1000).toFixed(1)} s ago`
</script>

<Stats>
	<Stat label="Block" value={newest ? height(newest.height) : ''} sub={newest ? ago(newest.time) : undefined} href={newest ? blockPath(newest.height) : undefined} live loading={!newest} />
	<Stat label="Block time" value={pace ? `${pace.toFixed(2)} s` : ''} sub={pace ? `last ${known} blocks` : undefined} loading={!pace} />
	<Stat
		label="Transactions a second"
		value={live ? live.perSecond.toFixed(1) : '–'}
		sub={peak ? `peak ${count(peak)} in the last minute` : undefined}
		live
		loading={!live && !failed.live}
	/>
	<Stat label="Today" value={today ? count(today.txs) : '–'} live loading={!today && !failed.network}>
		{#snippet sub()}
			{#if today?.usual}<Change value={today.txs / today.usual - 1} /> vs a usual day{/if}
		{/snippet}
	</Stat>
	<Stat label="All transactions" value={total !== undefined ? count(total) : '–'} sub="since November 2021" live loading={total === undefined && !failed.live} />
	<Stat label="INJ" value={price !== undefined ? fmtUsd(price) : '–'} live loading={price === undefined && !failed.economy}>
		{#snippet sub()}
			{#if change !== undefined}<Change value={change} /> 24h{/if}
		{/snippet}
	</Stat>
</Stats>
