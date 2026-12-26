<script lang="ts">
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { fmtAmount, fmtBrief, fmtPrice, fmtQuote, fmtSmall } from '$lib/format'
	import { marketUrl } from '../links'
	import { pairName } from '../markets'
	import type { AccountFill } from '../orders'
	import MarketIcon from './MarketIcon.svelte'

	// The account's last fills, a 32px row each: date and time, market with side (and Liquidation), price, size, value,
	// fee, and who filled it (RFQ: settled by TrueCurrent's contract; Book: the orderbook). Where there's little room (a
	// phone) a row has two lines: the side and the time under the market, the size under the price.
	// Props: fills.
	let { fills }: { fills: AccountFill[] } = $props()

	const th = '[&>th]:px-2 [&>th]:font-normal [&>th:first-child]:pl-3 [&>th:last-child]:pr-3 [&>th]:shadow-[inset_0_-1px_var(--border)]'
	const td = '[&>td]:px-2 [&>td:first-child]:pl-3 [&>td:last-child]:pr-3'
</script>

<table class="w-full text-xs">
	<thead class="text-muted-foreground sticky top-0 z-10 [background:linear-gradient(var(--band),var(--band)),var(--card)]">
		<tr class={['h-7 text-right text-[11px] whitespace-nowrap', th]}>
			<th class="text-left @max-[38rem]:hidden">Time</th>
			<th class="text-left">Market</th>
			<th>Price</th>
			<th class="@max-[38rem]:hidden">Size</th>
			<th class="@max-[44rem]:hidden">Value</th>
			<th class="@max-[52rem]:hidden">Fee</th>
			<th class="@max-[40rem]:hidden">Venue</th>
		</tr>
	</thead>
	<tbody>
		{#each fills as f (f.id + f.market.id)}
			<tr class={['h-8 border-b text-right whitespace-nowrap tabular-nums last:border-0 @max-[38rem]:h-11 @max-[38rem]:leading-4', td]}>
				<td class="text-muted-foreground text-left @max-[38rem]:hidden" title={fmtExactTime(f.at)}>{fmtDayTime(f.at)}</td>
				<td class="text-left">
					<a href={marketUrl(f.market)} class="group/market flex items-center gap-2">
						<MarketIcon market={f.market} />
						<span class="flex gap-2 @max-[38rem]:flex-col @max-[38rem]:gap-0">
							<span class="font-medium group-hover/market:underline">{pairName(f.market)}</span>
							<span class="flex gap-2">
								<span class={f.side === 'buy' ? 'text-long' : 'text-short'}>{f.side === 'buy' ? 'Buy' : 'Sell'}</span>
								{#if f.liquidation}<span class="text-warning">Liquidation</span>{/if}
								<span class="text-muted-foreground @min-[38rem]:hidden">{fmtDayTime(f.at)}</span>
							</span>
						</span>
					</a>
				</td>
				<td>
					{fmtPrice(f.price.toNumber())}
					<span class="text-muted-foreground block @min-[38rem]:hidden">{fmtBrief(f.quantity.toNumber())} {f.market.baseSymbol}</span>
				</td>
				<td class="@max-[38rem]:hidden">{fmtAmount(f.quantity.toNumber())} {f.market.baseSymbol}</td>
				<td class="@max-[44rem]:hidden">{fmtQuote(f.quantity.times(f.price).toNumber())}</td>
				<td class="text-muted-foreground @max-[52rem]:hidden" title="{f.fee.toFixed()} {f.market.quoteSymbol}">{fmtSmall(f.fee.toNumber())}</td>
				<td class="text-muted-foreground @max-[40rem]:hidden">{f.venue === 'rfq' ? 'RFQ' : 'Book'}</td>
			</tr>
		{/each}
	</tbody>
</table>
