<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtBrief, fmtSmall, fmtUsd, short } from '$lib/format'
	import { accountUrl, txUrl } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import type { Hex } from '$lib/wallet/wallet.svelte'
	import type { MemeLaunch, MemeTrade } from './types'

	// A coin's latest trades, newest first, for the Trades tab: how long ago, the side in its colour, the amount in the quote
	// with its USD value under it, the tokens, the trader and the transaction. The first 15, then "Show all". New trades slide
	// in at the top. In a narrow box without the trader, on a phone without the tokens too.
	// Props: launch (its quote and price), trades, now (ms), you? (the connected EVM address: its trades say "You"), onretry?
	// (given when the coin's trades couldn't be read: `trades` has only the user's own then).
	let { launch, trades, now, you, onretry }: { launch: MemeLaunch; trades: MemeTrade[]; now: number; you?: Hex; onretry?: () => Promise<void> } = $props()

	const ROWS = 15
	let all = $state(false)
	let busy = $state(false)

	async function retry() {
		busy = true
		await onretry?.()
		busy = false
	}

	const isYou = (trader: string) => !!you && trader.toLowerCase() === you.toLowerCase()
	const key = (t: MemeTrade) => `${t.txHash}:${t.side}:${t.tokenAmount}`
	/** USD per whole quote unit, from the coin's price in quote and in USD. */
	const quoteUsd = $derived(launch.priceUsd !== undefined && Number(launch.price) > 0 ? launch.priceUsd / Number(launch.price) : undefined)
	/** A second line under the amount: what it was in dollars, where that isn't what it was paid in. */
	const inUsd = $derived(quoteUsd !== undefined && launch.quote.symbol !== 'USDC')
	const th = 'h-8 px-2 text-xs font-normal first:pl-3 last:pr-3'
</script>

{#if trades.length}
	<div class="@container">
		<table class="w-full text-[13px]">
			<thead class="text-muted-foreground bg-band">
				<tr class="border-b">
					<th class={[th, 'text-left']}>Time</th>
					<th class={[th, 'text-left']}>Side</th>
					<th class={[th, 'text-right']}>{launch.quote.symbol}</th>
					<th class={[th, 'text-right @max-[21rem]:hidden']}><bdi>{launch.symbol}</bdi></th>
					<th class={[th, 'text-left @max-[26rem]:hidden']}>Trader</th>
					<th class={[th, 'w-10 text-right']}><span class="sr-only">Transaction</span></th>
				</tr>
			</thead>
			<tbody class={all ? undefined : 'steady'}>
				{#each all ? trades : trades.slice(0, ROWS) as t (key(t))}
					<tr class="border-b last:border-0" animate:flip={{ duration: ms(200) }} in:fade={{ duration: ms(200) }}>
						<td class="text-muted-foreground pr-2 pl-3 whitespace-nowrap tabular-nums" title={fmtExactTime(t.time * 1000)}>{fmtAge(t.time * 1000, now)} ago</td>
						<td class={['px-2', t.side === 'buy' ? 'text-long' : 'text-short']}>{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
						<td class="px-2 py-1.5 text-right leading-4 whitespace-nowrap tabular-nums" title={t.quoteAmount}>
							{fmtSmall(t.quoteAmount)}
							{#if inUsd && quoteUsd !== undefined}<span class="text-muted-foreground block text-xs">{fmtUsd(Number(t.quoteAmount) * quoteUsd)}</span>{/if}
						</td>
						<td class="px-2 text-right whitespace-nowrap tabular-nums @max-[21rem]:hidden" title={t.tokenAmount}>{fmtBrief(t.tokenAmount, 2)}</td>
						<td class="px-2 whitespace-nowrap @max-[26rem]:hidden">
							{#if isYou(t.trader)}<span class="font-medium">You</span>
							{:else}<a class="text-muted-foreground hover:text-foreground font-mono text-xs" href={accountUrl(t.trader)}>{short(t.trader)}</a>{/if}
						</td>
						<td class={[inUsd ? 'h-11' : 'h-9', 'pr-3 text-right']}>
							<a class="text-muted-foreground hover:text-foreground focus-visible:ring-ring -mr-1.5 inline-flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-2" href={txUrl(t.txHash)} aria-label="View transaction" title="View transaction">
								<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
							</a>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if !all && trades.length > ROWS}<More label="Show all {trades.length}" onclick={() => (all = true)} />{/if}
{:else if !onretry}
	<EmptyState title="No trades yet" />
{/if}
{#if onretry}<LoadError what={trades.length ? 'the other trades' : 'the trades'} {busy} onretry={retry} class={trades.length ? 'border-t' : ''} />{/if}
