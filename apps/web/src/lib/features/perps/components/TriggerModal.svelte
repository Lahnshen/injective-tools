<script lang="ts">
	import { untrack } from 'svelte'
	import { typedAmount } from '$lib/amount-field'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtAmount, fmtPct, fmtPrice, fmtQuote, fmtUsd } from '$lib/format'
	import { fetchBook } from '$lib/features/trade/book'
	import { type BigNumber, parseDecimal, plain, tickDecimals } from '$lib/features/trade/math'
	import { pairName, quoteUsd } from '$lib/features/trade/markets'
	import type { TriggerOrder } from '$lib/features/trade/orders'
	import { triggerOf, type Position } from '$lib/features/trade/positions'
	import { checkTrigger, priceForReturn, triggerMsgs, type TriggerKind } from '$lib/features/trade/triggers'
	import { broadcast } from '$lib/injective/tx'
	import { withTimeout } from '$lib/poll'
	import { depthNear } from '../depth'

	// Take profit and stop loss for one position: a price for each (filled in with the ones resting now), quick picks by
	// how much of the margin it would make or lose, what it comes to beside its title, and one button that sends both in one
	// transaction, cancelling the orders they replace (a price emptied cancels its order). They close at the market on the
	// orderbook: when the book within 1 % of the mark holds less than the position, the dialog says it may close for less.
	// Props: bind:open, position? (undefined while closed), triggers (the account's TP / SL orders), slippageBps, address,
	// onsuccess().
	interface Props {
		open: boolean
		position: Position | undefined
		triggers: TriggerOrder[]
		slippageBps: number
		address: string
		onsuccess: () => void
	}
	let { open = $bindable(false), position, triggers, slippageBps, address, onsuccess }: Props = $props()

	const PICKS = { tp: [0.1, 0.25, 0.5], sl: [-0.1, -0.25, -0.5] }

	const current = (kind: TriggerKind) => position && triggerOf(position, triggers, kind)
	/** The position has grown since its order was placed: the order would leave part of it open. */
	const partial = (kind: TriggerKind) => !!position && !!current(kind)?.quantity.lt(position.quantity)

	let text = $state<Record<TriggerKind, string>>({ tp: '', sl: '' })
	let thin = $state(false)

	// Each time it opens (not on every refresh of the position): the resting prices, and a look at the book near the mark.
	const opened = $derived(open && position ? `${position.subaccountId}:${position.market.id}` : '')
	$effect(() => {
		if (!opened) return
		return untrack(() => {
			const p = position!
			text = { tp: current('tp') ? plain(current('tp')!.triggerPrice) : '', sl: current('sl') ? plain(current('sl')!.triggerPrice) : '' }
			thin = false
			let alive = true
			withTimeout(fetchBook(p.market), 10_000)
				.then((book) => {
					// A long closes by selling into the bids, a short by buying the asks.
					const near = depthNear(p.isLong ? book.bids : book.asks, p.mark, 0.01, p.isLong ? 'bid' : 'ask')
					if (alive) thin = near.lt(p.quantity)
				})
				.catch(() => {})
			return () => {
				alive = false
			}
		})
	})

	const price = (kind: TriggerKind) => {
		const p = parseDecimal(text[kind])
		return p?.gt(0) ? p : undefined
	}
	const checks = $derived.by(() => {
		if (!position) return undefined
		return { tp: price('tp') && checkTrigger(position, 'tp', price('tp')!), sl: price('sl') && checkTrigger(position, 'sl', price('sl')!) }
	})
	const usd = $derived(position ? quoteUsd(position.market) : undefined)

	/** What changes: the new prices, and the resting orders they replace or that were emptied. */
	const plan = $derived.by(() => {
		const set: Partial<Record<TriggerKind, BigNumber>> = {}
		const replace: TriggerOrder[] = []
		for (const kind of ['tp', 'sl'] as const) {
			const next = price(kind)
			const now = current(kind)
			if (next && now?.triggerPrice.eq(next) && !partial(kind)) continue
			if (now) replace.push(now)
			if (next) set[kind] = next
		}
		return { set, replace }
	})
	const problem = $derived.by(() => {
		for (const kind of ['tp', 'sl'] as const) {
			const c = checks?.[kind]
			if (c && 'error' in c) return `Check the ${kind === 'tp' ? 'take profit' : 'stop loss'}`
		}
		if (!plan.replace.length && !plan.set.tp && !plan.set.sl) return price('tp') || price('sl') ? 'No changes' : 'Enter a price'
	})

	/** What it would make or lose: "≈ +$12.34 (+50%)", the share being the margin's. */
	function outcome({ pnl, ofMargin }: { pnl: BigNumber; ofMargin: number | undefined }): string {
		const n = pnl.toNumber()
		const amount = usd !== undefined ? fmtUsd(Math.abs(n * usd)) : `${fmtQuote(Math.abs(n))} ${position?.market.quoteSymbol}`
		return `≈ ${n >= 0 ? '+' : '−'}${amount}${ofMargin === undefined ? '' : ` (${ofMargin >= 0 ? '+' : '−'}${fmtPct(Math.abs(ofMargin), 0)})`}`
	}

	const label = $derived(plan.set.tp && plan.set.sl ? 'Set take profit and stop loss' : plan.set.tp ? 'Set take profit' : plan.set.sl ? 'Set stop loss' : 'Cancel the orders')
</script>

{#snippet part(kind: TriggerKind, title: string)}
	{@const c = checks?.[kind]}
	{@const now = current(kind)}
	<div class="tile flex flex-col gap-2 p-3">
		<!-- What it comes to stands here, not on a line of its own: the tile keeps its height. -->
		<div class="flex items-baseline justify-between gap-3 text-xs leading-4">
			<span class="shrink-0 font-medium">{title}</span>
			<span class="min-w-0 truncate tabular-nums">
				{#if c && 'error' in c}
					<span class="text-destructive">{c.error}</span>
				{:else if now && partial(kind) && price(kind)?.eq(now.triggerPrice)}
					<span class="text-warning">Covers only {fmtAmount(now.quantity.toNumber())} {position?.market.baseSymbol}</span>
				{:else if c}
					<span class={c.pnl.lt(0) ? 'text-short' : 'text-long'}>{outcome(c)}</span>
				{:else if now}
					<span class="text-muted-foreground">Cancels the one at {fmtPrice(now.triggerPrice.toNumber())}</span>
				{/if}
			</span>
		</div>
		<label class="field h-8 gap-2 px-2.5">
			<span class="text-muted-foreground shrink-0 text-xs">Price</span>
			<input
				data-autofocus={kind === 'tp' ? true : undefined}
				class="placeholder:text-muted-foreground/50 min-w-0 flex-1 bg-transparent text-right text-[13px] tabular-nums outline-none"
				inputmode="decimal"
				autocomplete="off"
				placeholder="None"
				aria-label="{title} price in {position?.market.quoteSymbol}"
				aria-invalid={!!c && 'error' in c}
				value={text[kind]}
				oninput={(event) => position && (text[kind] = typedAmount(event, tickDecimals(position.market.priceTick), text[kind]))}
			/>
		</label>
		<div class="flex gap-1">
			{#each PICKS[kind] as pick (pick)}
				{@const at = position && priceForReturn(position, pick)}
				<button
					type="button"
					class="bg-foreground/[0.05] hover:bg-foreground/[0.09] text-muted-foreground hover:text-foreground h-6 flex-1 rounded-sm text-[11px] tabular-nums transition-colors duration-100 disabled:opacity-40"
					disabled={!at}
					title={at ? `${fmtPrice(at.toNumber())}: ${pick > 0 ? '+' : '−'}${fmtPct(Math.abs(pick), 0)} of the margin` : undefined}
					onclick={() => at && (text[kind] = plain(at))}
				>
					{pick > 0 ? '+' : '−'}{fmtPct(Math.abs(pick), 0)}
				</button>
			{/each}
		</div>
	</div>
{/snippet}

<Modal
	bind:open
	title="Take profit and stop loss"
	description={position ? `${pairName(position.market)} ${position.isLong ? 'Long' : 'Short'} ${fmtAmount(position.quantity.toNumber())} ${position.market.baseSymbol}, entry ${fmtPrice(position.entry.toNumber())}` : undefined}
	size="sm"
>
	{#if position}
		<div class="flex flex-col gap-3">
			{@render part('tp', 'Take profit')}
			{@render part('sl', 'Stop loss')}
			{#if thin}<Notice tone="warning">Few orders are near this price: it may close for less.</Notice>{/if}
			<TxButton
				{label}
				disabled={!!problem}
				disabledReason={problem}
				successTitle="Orders placed"
				run={() => broadcast(triggerMsgs(position, plan.set, plan.replace.map((t) => ({ hash: t.hash, marketId: t.market.id, subaccountId: t.subaccountId })), slippageBps, address))}
				onSuccess={() => {
					open = false
					onsuccess()
				}}
			/>
		</div>
	{/if}
</Modal>
