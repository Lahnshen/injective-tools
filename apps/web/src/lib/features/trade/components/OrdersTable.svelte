<script lang="ts">
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtAmount, fmtBrief, fmtPrice, fmtQuote } from '$lib/format'
	import { broadcast } from '$lib/injective/tx'
	import { marketUrl } from '../links'
	import { pairName } from '../markets'
	import { cancelMsg, type OpenOrder, type TriggerOrder } from '../orders'
	import { cancelTriggerMsg } from '../triggers'
	import MarketIcon from './MarketIcon.svelte'

	// Open perp orders, a 32px row each, newest first: limit orders, and take profit / stop loss orders resting on positions.
	// Market with side (or what it closes), what kind it is (and its flags), its price (a trigger's: where it fires), filled of size with its
	// value, and Cancel. Where there's little room (a phone) a row has two lines: the size under the price.
	// Props: orders, triggers? (TP / SL orders), address, onchange().
	interface Props {
		orders: OpenOrder[]
		triggers?: TriggerOrder[]
		address: string
		onchange: () => void
	}
	let { orders, triggers = [], address, onchange }: Props = $props()

	type Line =
		| { kind: 'limit'; key: string; at: number; order: OpenOrder }
		| { kind: 'trigger'; key: string; at: number; order: TriggerOrder }
	const lines = $derived<Line[]>(
		[...orders.map((o): Line => ({ kind: 'limit', key: o.hash, at: o.createdAt, order: o })), ...triggers.map((t): Line => ({ kind: 'trigger', key: t.hash, at: t.createdAt, order: t }))].sort((a, b) => b.at - a.at),
	)

	const KIND = { tp: 'Take profit', sl: 'Stop loss' }
	const KIND_TONE = { tp: 'text-long', sl: 'text-short' }

	const th = '[&>th]:px-2 [&>th]:font-normal [&>th:first-child]:pl-3 [&>th:last-child]:pr-3 [&>th]:shadow-[inset_0_-1px_var(--border)]'
	const td = '[&>td]:px-2 [&>td:first-child]:pl-3 [&>td:last-child]:pr-3'
</script>

{#snippet under(size: number, symbol: string)}
	<span class="text-muted-foreground block @min-[38rem]:hidden">{fmtBrief(size)} {symbol}</span>
{/snippet}

<table class="w-full text-xs">
	<thead class="text-muted-foreground sticky top-0 z-10 [background:linear-gradient(var(--band),var(--band)),var(--card)]">
		<tr class={['h-7 text-right text-[11px] whitespace-nowrap', th]}>
			<th class="text-left">Market</th>
			<th class="text-left @max-[38rem]:hidden">Type</th>
			<th>Price</th>
			<th class="@max-[38rem]:hidden">Filled / Size</th>
			<th class="@max-[48rem]:hidden">Value</th>
			<th class="w-px"><span class="sr-only">Actions</span></th>
		</tr>
	</thead>
	<tbody>
		{#each lines as l (l.key)}
			{@const o = l.order}
			{@const buy = o.side === 'buy'}
			{@const closes = l.kind === 'trigger' || l.order.reduceOnly}
			<tr class={['group h-8 border-b text-right whitespace-nowrap tabular-nums last:border-0 @max-[38rem]:h-11 @max-[38rem]:leading-4', td]}>
				<td class="text-left">
					<a href={marketUrl(o.market)} class="group/market flex items-center gap-2">
						<MarketIcon market={o.market} />
						<span class="flex gap-2 @max-[38rem]:flex-col @max-[38rem]:gap-0">
							<span class="font-medium group-hover/market:underline">{pairName(o.market)}</span>
							<span class="flex gap-2">
								{#if l.kind === 'trigger'}<span class={['@min-[38rem]:hidden', KIND_TONE[l.order.kind]]}>{KIND[l.order.kind]}</span>{/if}
								{#if closes}<span class={['text-muted-foreground', l.kind === 'trigger' && '@max-[38rem]:hidden']}>Close {buy ? 'short' : 'long'}</span>{:else}<span class={buy ? 'text-long' : 'text-short'}>{buy ? 'Long' : 'Short'}</span>{/if}
							</span>
						</span>
					</a>
				</td>
				{#if l.kind === 'limit'}
					{@const flags = [l.order.postOnly && 'Post-only', l.order.reduceOnly && 'Reduce-only'].filter(Boolean)}
					<td class="text-left @max-[38rem]:hidden">Limit{#if flags.length}<span class="text-muted-foreground ml-1.5">{flags.join(', ')}</span>{/if}</td>
					<td>{fmtPrice(l.order.price.toNumber())}{@render under(l.order.quantity.toNumber(), o.market.baseSymbol)}</td>
					<td class="@max-[38rem]:hidden">{fmtAmount(l.order.quantity.minus(l.order.unfilled).toNumber())} / {fmtAmount(l.order.quantity.toNumber())} {o.market.baseSymbol}</td>
					<td class="text-muted-foreground @max-[48rem]:hidden">{fmtQuote(l.order.quantity.times(l.order.price).toNumber())}</td>
					<td>
						<TxButton label="Cancel" variant="row" size="xs" class="-mr-2" successTitle="Order cancelled" run={() => broadcast(cancelMsg(l.order, address))} onSuccess={onchange} />
					</td>
				{:else}
					<td class={['text-left @max-[38rem]:hidden', KIND_TONE[l.order.kind]]}>{KIND[l.order.kind]}</td>
					<td title="Fires when the mark reaches it; fills at {fmtPrice(l.order.price.toNumber())} or better">
						{fmtPrice(l.order.triggerPrice.toNumber())}{@render under(l.order.quantity.toNumber(), o.market.baseSymbol)}
					</td>
					<td class="@max-[38rem]:hidden">{fmtAmount(l.order.quantity.toNumber())} {o.market.baseSymbol}</td>
					<td class="text-muted-foreground @max-[48rem]:hidden">{fmtQuote(l.order.quantity.times(l.order.triggerPrice).toNumber())}</td>
					<td>
						<TxButton
							label="Cancel"
							variant="row"
							size="xs"
							class="-mr-2"
							successTitle="Order cancelled"
							run={() => broadcast(cancelTriggerMsg({ hash: l.order.hash, marketId: l.order.market.id, subaccountId: l.order.subaccountId }, address))}
							onSuccess={onchange}
						/>
					</td>
				{/if}
			</tr>
		{/each}
	</tbody>
</table>
