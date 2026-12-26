<script lang="ts">
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { fmtSmall } from '$lib/format'
	import MarketIcon from '$lib/features/trade/components/MarketIcon.svelte'
	import { perpUrl } from '$lib/features/trade/links'
	import { pairName } from '$lib/features/trade/markets'
	import type { FundingPayment } from '../funding'

	// The account's last funding payments, a 32px row each: received (positive) or paid (negative), by market. Where
	// there's little room (a phone) the time is under the market.
	// Props: payments.
	let { payments }: { payments: FundingPayment[] } = $props()

	const th = '[&>th]:px-2 [&>th]:font-normal [&>th:first-child]:pl-3 [&>th:last-child]:pr-3 [&>th]:shadow-[inset_0_-1px_var(--border)]'
	const td = '[&>td]:px-2 [&>td:first-child]:pl-3 [&>td:last-child]:pr-3'
</script>

<table class="w-full text-xs">
	<thead class="text-muted-foreground sticky top-0 z-10 [background:linear-gradient(var(--band),var(--band)),var(--card)]">
		<tr class={['h-7 text-right text-[11px] whitespace-nowrap', th]}>
			<th class="text-left @max-[38rem]:hidden">Time</th>
			<th class="text-left">Market</th>
			<th>Payment</th>
		</tr>
	</thead>
	<tbody>
		{#each payments as p (`${p.market.id}:${p.at}`)}
			{@const amount = p.amount.toNumber()}
			<tr class={['h-8 border-b text-right whitespace-nowrap tabular-nums last:border-0 @max-[38rem]:h-11 @max-[38rem]:leading-4', td]}>
				<td class="text-muted-foreground text-left @max-[38rem]:hidden" title={fmtExactTime(p.at)}>{fmtDayTime(p.at)}</td>
				<td class="text-left">
					<a href={perpUrl(p.market.id)} class="group/market inline-flex items-center gap-2">
						<MarketIcon market={p.market} />
						<span>
							<span class="font-medium group-hover/market:underline">{pairName(p.market)}</span>
							<span class="text-muted-foreground block @min-[38rem]:hidden">{fmtDayTime(p.at)}</span>
						</span>
					</a>
				</td>
				<td class={[amount > 0 && 'text-long', amount < 0 && 'text-short']} title="{p.amount.toFixed()} {p.market.quoteSymbol}">
					{amount > 0 ? '+' : ''}{fmtSmall(amount)} {p.market.quoteSymbol}
				</td>
			</tr>
		{/each}
	</tbody>
</table>
