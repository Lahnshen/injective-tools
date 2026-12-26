<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtPrice, fmtQuote } from '$lib/format'
	import { broadcast } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import { pairName } from '../markets'
	import { type BigNumber, liquidationPrice, parseDecimal, ZERO } from '../math'
	import { addMarginMsg, type Position } from '../positions'

	// Adds margin to a perp position from the wallet (MsgIncreasePositionMargin), showing the new margin and the
	// liquidation price it moves to.
	// Props: bind:open, position (undefined while closed), address, onsuccess().
	interface Props {
		open: boolean
		position: Position | undefined
		address: string
		onsuccess: () => void
	}
	let { open = $bindable(false), position, address, onsuccess }: Props = $props()

	let amount = $state('')
	$effect(() => {
		if (open) amount = ''
	})

	const m = $derived(position?.market)
	const balance = $derived(m && knownBalance(m.quoteDenom))
	const add = $derived(m ? (parseDecimal(amount) ?? ZERO).decimalPlaces(m.quoteDecimals) : ZERO)
	const after = $derived(position ? position.margin.plus(add) : undefined)
	const liquidation = $derived(
		position && after
			? liquidationPrice({ isLong: position.isLong, entry: position.entry, quantity: position.quantity, margin: after, maintenanceMarginRatio: position.market.maintenanceMarginRatio })
			: undefined,
	)
	// A long with more margin than it's worth can't be liquidated.
	const price = (p: BigNumber) => (p.gt(0) ? fmtPrice(p.toNumber()) : 'None')
	const tooMuch = $derived(!!m && balance !== undefined && add.shiftedBy(m.quoteDecimals).gt(balance.toString()))
</script>

<Modal bind:open title="Add margin" description={position ? `${pairName(position.market)} ${position.isLong ? 'Long' : 'Short'}` : undefined} size="sm">
	{#if position && m}
		<div class="flex flex-col gap-3">
			<AmountInput label="Amount" bind:amount denom={m.quoteDenom} decimals={m.quoteDecimals} {balance} usd={add.gt(0) ? usdValue(m.quoteDenom, add.shiftedBy(m.quoteDecimals).toFixed(0)) : undefined} tokenSelect={false} />
			<dl class="rows px-3">
				<div>
					<dt>Margin</dt>
					<dd>{fmtQuote(position.margin.toNumber())}{#if after && add.gt(0)}{' → '}{fmtQuote(after.toNumber())}{/if} {m.quoteSymbol}</dd>
				</div>
				<div>
					<dt>Liq. price</dt>
					<dd>{price(position.liquidation)}{#if liquidation && add.gt(0)}{' → ≈ '}{price(liquidation)}{/if}</dd>
				</div>
			</dl>
			<TxButton
				label="Add margin"
				run={() => broadcast(addMarginMsg(position, address, add))}
				disabled={!add.gt(0) || tooMuch}
				disabledReason={tooMuch ? `Not enough ${m.quoteSymbol}` : 'Enter an amount'}
				successTitle="Margin added"
				onSuccess={() => {
					open = false
					onsuccess()
				}}
			/>
		</div>
	{/if}
</Modal>
