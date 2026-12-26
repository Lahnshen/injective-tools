<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fly } from 'svelte/transition'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtSmall, short } from '$lib/format'
	import { ms } from '$lib/motion'
	import { tradeWords } from './list'
	import MemeAvatar from './MemeAvatar.svelte'
	import type { MemeRecentTrade } from './types'

	// The latest trades over every coin, on one line that scrolls sideways: "0x1a2b…9c0d bought 0.5 INJ of NINJA, 3m ago",
	// the coin's picture before it, the side in its colour. Each one opens its coin. New ones slide in from the left while
	// the others move along; nothing moves while the pointer is on the line.
	// Props: trades (newest first), now (ms, for the ages).
	let { trades, now }: { trades: MemeRecentTrade[]; now: number } = $props()

	const key = (t: MemeRecentTrade) => `${t.txHash}:${t.coin.id}:${t.side}:${t.tokenAmount}`

	let hovering = $state(false)
	// svelte-ignore state_referenced_locally
	let shown = $state.raw(trades)
	$effect(() => {
		if (!hovering) shown = trades
	})
</script>

<ul
	class="fade-x flex h-7 items-center gap-5 overflow-x-auto overflow-y-hidden text-xs whitespace-nowrap [scrollbar-width:none]"
	aria-label="Latest trades"
	onpointerenter={() => (hovering = true)}
	onpointerleave={() => (hovering = false)}
>
	{#each shown as t (key(t))}
		{@const words = tradeWords(t, fmtSmall)}
		<li class="shrink-0" animate:flip={{ duration: ms(250) }} in:fly={{ x: -24, duration: ms(250) }}>
			<a href="/memes/{t.coin.id}" class="group focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2">
				<MemeAvatar image={t.coin.image} class="size-4 rounded-sm" />
				<span class="text-muted-foreground font-mono text-[11px]">{short(t.trader.toLowerCase())}</span>
				<span class={t.side === 'buy' ? 'text-long' : 'text-short'}>{words.verb}</span>
				<span class="group-hover:text-foreground"><bdi>{words.what}</bdi>,</span>
				<span class="text-muted-foreground tabular-nums" title={fmtExactTime(t.time * 1000)}>{fmtAge(t.time * 1000, now)} ago</span>
			</a>
		</li>
	{/each}
</ul>
