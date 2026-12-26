<script lang="ts">
	import Rolling from '$lib/components/Rolling.svelte'
	import { fmtUsd } from '$lib/format'
	import SessionBar from '$lib/features/rfq/components/SessionBar.svelte'
	import { big } from '$lib/features/trade/math'
	import { quoteUsd, type Market } from '$lib/features/trade/markets'
	import { lockedFunds, type OpenOrder } from '$lib/features/trade/orders'
	import type { Position } from '$lib/features/trade/positions'
	import { balanceOf, balances } from '$lib/stores/balances.svelte'
	import { connected } from '$lib/wallet/wallet.svelte'

	// The account at the bottom of the order column, in USD, each figure rolling as it changes: what it's worth (the wallet's
	// quote tokens, the margin open orders hold, and the positions), what's in positions (their margin and unrealized PnL),
	// and the unrealized PnL. Then one-click trading's line, while it's on. Nothing without a wallet.
	// Props: markets, positions? (marks and PnL as shown on the page; undefined while loading), orders?, failed? (positions
	// didn't load).
	interface Props {
		markets: Market[]
		positions: Position[] | undefined
		orders: OpenOrder[] | undefined
		failed?: boolean
	}
	let { markets, positions, orders, failed = false }: Props = $props()

	/** One market per quote token: each token's balance counts once. */
	const quotes = $derived([...new Map(markets.map((m) => [m.quoteDenom, m])).values()])

	const totals = $derived.by(() => {
		// The wallet and the positions both have to be known: a figure without one of them would be wrong.
		if (!positions || !balances.updatedAt) return undefined
		let free = 0
		for (const m of quotes) free += big(balanceOf(m.quoteDenom).toString()).shiftedBy(-m.quoteDecimals).toNumber() * (quoteUsd(m) ?? 0)
		// An open order's margin left the wallet when it was placed: it's still the account's.
		for (const o of orders ?? []) free += lockedFunds(o).amount.toNumber() * (quoteUsd(o.market) ?? 0)
		let margin = 0
		let pnl = 0
		for (const p of positions) {
			const usd = quoteUsd(p.market) ?? 0
			margin += p.margin.toNumber() * usd
			pnl += p.pnl.toNumber() * usd
		}
		return { all: free + margin + pnl, held: margin + pnl, pnl }
	})

	const row = 'flex h-6 items-center justify-between gap-3 text-xs'
</script>

{#snippet value(usd: number | undefined, tone = '')}
	<dd class={['tabular-nums', tone]}>
		{#if usd !== undefined}<Rolling value={fmtUsd(usd)} />{:else if failed || balances.error}<span class="text-muted-foreground">–</span>{:else}<span class="skeleton inline-block h-3 w-16 rounded-sm align-middle"></span>{/if}
	</dd>
{/snippet}

{#if connected()}
	<section class="flex flex-col border-t px-3 py-2" aria-label="Account">
		<dl class="flex flex-col">
			<div class={row}>
				<dt class="text-muted-foreground">Account value</dt>
				{@render value(totals?.all)}
			</div>
			<div class={row}>
				<dt class="text-muted-foreground">In positions</dt>
				{@render value(totals?.held)}
			</div>
			<div class={row}>
				<dt class="text-muted-foreground">Unrealized PnL</dt>
				{@render value(totals?.pnl, totals ? (totals.pnl > 0 ? 'text-long' : totals.pnl < 0 ? 'text-short' : '') : '')}
			</div>
		</dl>
		<SessionBar />
	</section>
{/if}
