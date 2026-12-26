<script lang="ts">
	import MoreIcon from '$lib/icons/more-fill.svelte'
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip'
	import { typedAmount } from '$lib/amount-field'
	import Modal from '$lib/components/Modal.svelte'
	import { Button, buttonVariants } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtAmount, fmtBrief, fmtPct, fmtPrice, fmtQuote } from '$lib/format'
	import { flash } from '$lib/features/perps/flash'
	import { cn } from '$lib/utils'
	import { marketUrl } from '../links'
	import { BigNumber, parseDecimal, plain, tickDecimals, toTick } from '../math'
	import { pairName } from '../markets'
	import type { TriggerOrder } from '../orders'
	import { leverageLabel, triggerOf, type Position } from '../positions'
	import MarketIcon from './MarketIcon.svelte'

	// Open perp positions, a 32px row each: market with side and leverage in its colour, size and what it's worth, entry,
	// mark, liquidation price, margin, unrealized PnL with its return on the margin (it flashes as it moves), take profit /
	// stop loss (their prices, or Add), and Close: at the market, or at a limit (a reduce-only limit order at a price typed
	// in a dialog); Add margin in the More menu. What closing does is the page's: this table only asks for it. The chain
	// refuses closing orders under the market's minimum notional too, so such a position's Close says why. Columns go by
	// the room the table has, and so does closing at a limit (into the More menu). On a phone a row has two lines: the
	// market, the size and the PnL, each with what goes with it under it.
	// Props: positions (marks and PnL as the page wants them shown), triggers? (TP / SL orders), closing? (key of the
	// position being closed: `${subaccountId}:${marketId}`), disabled? (another trade is running), onclose(p),
	// onlimitclose(p, price), onaddmargin(p), ontriggers?(p) (open its TP / SL).
	interface Props {
		positions: Position[]
		triggers?: TriggerOrder[]
		closing?: string
		disabled?: boolean
		onclose: (p: Position) => void
		onlimitclose: (p: Position, price: BigNumber) => void
		onaddmargin: (p: Position) => void
		ontriggers?: (p: Position) => void
	}
	let { positions, triggers = [], closing, disabled = false, onclose, onlimitclose, onaddmargin, ontriggers }: Props = $props()

	const keyOf = (p: Position) => `${p.subaccountId}:${p.market.id}`
	const signed = (n: number) => `${n >= 0 ? '+' : '−'}${fmtQuote(Math.abs(n))}`
	/** Six figures and more cut short, so that a big position doesn't widen the table; exact in the title. */
	const brief = (n: number) => (n >= 1e5 ? fmtBrief(n) : fmtQuote(n))
	/** From here on both ways to close fit in a row. */
	const ROOMY = 56 * 16
	let width = $state(0)

	/** Within 15% of being liquidated: the price turns amber. */
	const closeToLiquidation = (p: Position) => p.liquidation.gt(0) && p.mark.gt(0) && p.mark.minus(p.liquidation).abs().div(p.mark).lt(0.15)

	const belowMinimum = (p: Position) => p.quantity.abs().times(p.mark).lt(p.market.minNotional)
	const minimumReason = (p: Position) => {
		const min = `${plain(p.market.minNotional)} ${p.market.quoteSymbol}`
		return `Worth less than this market's minimum order (${min}), so the chain won't accept a closing order. To exit, trade at least ${min} the other way, then close what's left.`
	}

	// --- Limit close: a dialog for one position at a time ---
	let limitFor = $state<Position>()
	let limitOpen = $state(false)
	let limitText = $state('')
	function openLimit(p: Position) {
		limitFor = p
		// It starts at the mark price, on the tick.
		limitText = plain(toTick(p.mark, p.market.priceTick))
		limitOpen = true
	}
	// A closing long sells: a price off the tick rounds up for it (down for a short), toward the user.
	const limitPrice = $derived.by(() => {
		const p = limitFor
		const price = parseDecimal(limitText)
		return p && price?.gt(0) ? toTick(price, p.market.priceTick, p.isLong ? 'up' : 'down') : undefined
	})

	const menu = 'overlay w-40 p-1'
	const item = 'data-highlighted:bg-muted h-8 min-h-0 gap-2 rounded-md px-2 text-[13px]'
	const iconButton = 'text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] data-open:text-foreground focus-visible:ring-ring inline-flex size-6 items-center justify-center rounded-sm border-0 bg-transparent outline-none focus-visible:ring-2 disabled:opacity-50'
	const th = '[&>th]:px-2 @max-[26rem]:[&>th]:px-1.5 [&>th]:font-normal [&>th:first-child]:pl-3 [&>th:last-child]:pr-3 [&>th]:shadow-[inset_0_-1px_var(--border)]'
	const td = '[&>td]:px-2 @max-[26rem]:[&>td]:px-1.5 [&>td:first-child]:pl-3 [&>td:last-child]:pr-3'
</script>

<div bind:clientWidth={width}>
	<table class="w-full text-xs">
		<thead class="text-muted-foreground sticky top-0 z-10 [background:linear-gradient(var(--band),var(--band)),var(--card)]">
			<tr class={['h-7 text-right text-[11px] whitespace-nowrap', th]}>
				<th class="text-left">Market</th>
				<th>Size</th>
				<th class="@max-[47rem]:hidden">Entry</th>
				<th class="@max-[57rem]:hidden">Mark</th>
				<th class="@max-[44rem]:hidden">Liq. price</th>
				<th class="@max-[64rem]:hidden">Margin</th>
				<th><span title="Unrealized PnL, and its return on the margin">PnL</span></th>
				{#if ontriggers}<th class="@max-[38rem]:hidden">TP / SL</th>{/if}
				<th class="w-px"><span class="sr-only">Actions</span></th>
			</tr>
		</thead>
		<tbody>
			{#each positions as p (keyOf(p))}
				{@const pnl = p.pnl.toNumber()}
				{@const key = keyOf(p)}
				{@const value = p.quantity.times(p.mark).toNumber()}
				{@const tp = triggerOf(p, triggers, 'tp')}
				{@const sl = triggerOf(p, triggers, 'sl')}
				<tr class={['group h-8 border-b text-right whitespace-nowrap tabular-nums last:border-0 @max-[38rem]:h-11 @max-[38rem]:leading-4', td]}>
					<td class="text-left">
						<a href={marketUrl(p.market)} class="group/market flex items-center gap-2">
							<MarketIcon market={p.market} />
							<span class="flex gap-2 @max-[38rem]:flex-col @max-[38rem]:gap-0">
								<span class="font-medium group-hover/market:underline">{pairName(p.market)}</span>
								<span class={p.isLong ? 'text-long' : 'text-short'}>{p.isLong ? 'Long' : 'Short'} {leverageLabel(p.leverage)}</span>
							</span>
						</a>
					</td>
					<td title="{plain(p.quantity)} {p.market.baseSymbol}, worth {fmtQuote(value)} {p.market.quoteSymbol}">
						{fmtBrief(p.quantity.toNumber())}<span class="@max-[26rem]:hidden">&nbsp;{p.market.baseSymbol}</span>
						<!-- Quote amounts carry no unit, which would widen the table: it's in their titles. -->
						<span class="text-muted-foreground ml-1 @max-[38rem]:ml-0 @max-[38rem]:block @min-[38rem]:@max-[52rem]:hidden">{brief(value)}</span>
					</td>
					<td class="@max-[47rem]:hidden">{fmtPrice(p.entry.toNumber())}</td>
					<td class="@max-[57rem]:hidden" {@attach flash(p.mark.toNumber())}>{fmtPrice(p.mark.toNumber())}</td>
					<!-- The indexer gives a long with more margin than notional a negative price: it can't be liquidated. -->
					<td class={['@max-[44rem]:hidden', closeToLiquidation(p) ? 'text-warning' : !p.liquidation.gt(0) && 'text-muted-foreground']}>{p.liquidation.gt(0) ? fmtPrice(p.liquidation.toNumber()) : 'None'}</td>
					<td class="@max-[64rem]:hidden" title="{plain(p.margin)} {p.market.quoteSymbol}, after funding owed">{brief(p.margin.toNumber())}</td>
					<td class={pnl >= 0 ? 'text-long' : 'text-short'} title="{signed(pnl)} {p.market.quoteSymbol}">
						<span {@attach flash(pnl)}>{pnl >= 0 ? '+' : '−'}{brief(Math.abs(pnl))}</span>
						{#if p.margin.gt(0)}<span class="ml-1 opacity-80 @max-[38rem]:ml-0 @max-[38rem]:block">({pnl >= 0 ? '+' : '−'}{fmtPct(Math.abs(p.pnl.div(p.margin).toNumber()), 1)})</span>{/if}
					</td>
					{#if ontriggers}
						<td class="@max-[38rem]:hidden">
							<button
								type="button"
								class="hover:text-foreground focus-visible:ring-ring rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2"
								aria-label="Take profit and stop loss: {pairName(p.market)}"
								onclick={() => ontriggers(p)}
							>
								{#if tp || sl}
									<span class={tp ? 'text-long' : 'text-muted-foreground'}>{tp ? fmtPrice(tp.triggerPrice.toNumber()) : '–'}</span>
									<span class="text-muted-foreground">/</span>
									<span class={sl ? 'text-short' : 'text-muted-foreground'}>{sl ? fmtPrice(sl.triggerPrice.toNumber()) : '–'}</span>
								{:else}
									<span class="text-muted-foreground">Add</span>
								{/if}
							</button>
						</td>
					{/if}
					<td>
						<span class="-mr-1.5 flex items-center justify-end gap-0.5">
							{#if belowMinimum(p)}
								<!-- aria-disabled, not disabled: a disabled button gets no hover or focus, so its reason could never show.
								     toggleable lets a tap open it on touch screens. -->
								<Tooltip toggleable>
									<TooltipTrigger aria-disabled="true" class={cn(buttonVariants({ variant: 'row', size: 'xs' }), 'cursor-not-allowed opacity-50')}>Close</TooltipTrigger>
									<TooltipContent side="left" class="tooltip">{minimumReason(p)}</TooltipContent>
								</Tooltip>
							{:else}
								<Button variant="row" size="xs" disabled={disabled || !!closing} aria-busy={closing === key} title="Close all of it at the market" onclick={() => onclose(p)}>
									{#if closing === key}<Spinner class="size-3" />{/if}{width >= ROOMY ? 'Market' : 'Close'}
								</Button>
								{#if width >= ROOMY}<Button variant="row" size="xs" disabled={disabled || !!closing} title="Close at a price" onclick={() => openLimit(p)}>Limit</Button>{/if}
							{/if}
							<Menu>
								<MenuTrigger class={iconButton} aria-label="More actions: {p.market.ticker}" title="More">
									<MoreIcon class="size-3.5" aria-hidden="true" />
								</MenuTrigger>
								<MenuContent side="bottom" align="end" sideOffset={4} class={menu}>
									{#if width < ROOMY && !belowMinimum(p)}<MenuItem class={item} disabled={disabled || !!closing} onSelect={() => openLimit(p)}>Close at a price</MenuItem>{/if}
									<MenuItem class={item} onSelect={() => onaddmargin(p)}>Add margin</MenuItem>
									{#if ontriggers}<MenuItem class={item} onSelect={() => ontriggers(p)}>Take profit / stop loss</MenuItem>{/if}
								</MenuContent>
							</Menu>
						</span>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<Modal bind:open={limitOpen} title="Limit close" description={limitFor ? `${pairName(limitFor.market)} ${limitFor.isLong ? 'Long' : 'Short'}` : undefined} size="sm">
	{#if limitFor}
		{@const p = limitFor}
		<div class="flex flex-col gap-3">
			<!-- The price on a tile, its edge showing the focus. -->
			<label class="tile has-[input:focus]:inset-ring-ring flex flex-col gap-1.5 p-3 inset-ring inset-ring-transparent transition-shadow">
				<span class="text-muted-foreground text-xs leading-4">Price</span>
				<span class="flex h-8 items-center gap-3">
					<input
						data-autofocus
						class="h-8 w-full min-w-0 flex-1 bg-transparent text-2xl tracking-[-0.02em] tabular-nums outline-none"
						inputmode="decimal"
						autocomplete="off"
						aria-label="Limit price in {p.market.quoteSymbol}"
						value={limitText}
						oninput={(event) => (limitText = typedAmount(event, tickDecimals(p.market.priceTick), limitText))}
					/>
					<span class="text-muted-foreground shrink-0 text-xs">{p.market.quoteSymbol}</span>
				</span>
			</label>
			<p class="text-muted-foreground px-3 text-xs leading-4">Reduce-only, on the orderbook: {fmtAmount(p.quantity.toNumber())} {p.market.baseSymbol} at this price or better.</p>
			<Button
				size="lg"
				class="w-full"
				disabled={!limitPrice || disabled || !!closing}
				onclick={() => {
					if (!limitPrice) return
					limitOpen = false
					onlimitclose(p, limitPrice)
				}}
			>
				{limitPrice ? `Close at ${fmtPrice(limitPrice.toNumber())}` : 'Enter a price'}
			</Button>
		</div>
	{/if}
</Modal>
