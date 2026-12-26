<script lang="ts">
	import ChevronIcon from '$lib/icons/arrow-down-s-line.svelte'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ExchangeIcon from '$lib/icons/exchange-line.svelte'
	import MergeIcon from '$lib/icons/git-merge-line.svelte'
	import SeedlingIcon from '$lib/icons/seedling-line.svelte'
	import StackIcon from '$lib/icons/stack-line.svelte'
	import SwapIcon from '$lib/icons/swap-line.svelte'
	import { Radio, RadioGroup } from '@ui-sdk/svelte/radio'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import { fmtPct, fmtPrice, fmtRaw, toHuman } from '$lib/format'
	import { ms } from '$lib/motion'
	import type { Token } from '$lib/tokens/types'
	import { slide } from 'svelte/transition'
	import { leadOver, LEAD_SHOWN } from '../figures'
	import type { RefusedVenue } from '../quotes'
	import type { Quote, VenueId } from '../types'

	// Under the swap button once there's a quote. Always one line: the rate (a click turns it round) and the route in words,
	// which opens the rest: price impact, minimum received (or a Helix market order's worst price), fee, network fee, and every
	// venue that answered, best first, to pick another. The best one leads the next by a line when it's worth saying.
	// Props: quotes, selected, stale (asked again for another slippage: dimmed), from, to, canEvm (the wallet can sign EVM
	// transactions; true before one connects), impact? (1 − USD out / USD in), refused, failed (venues that couldn't be
	// asked), bind:open (the rest is shown; the page keeps the choice), symbolOf (a token in any form a venue names it),
	// tokenFor, onselect(venue).
	interface Props {
		quotes: Quote[]
		selected: Quote
		stale: boolean
		from: Token
		to: Token
		canEvm: boolean
		impact?: number
		refused: RefusedVenue[]
		failed: string[]
		open: boolean
		symbolOf: (form: string) => string
		tokenFor: (denom: string) => Token
		onselect: (venue: VenueId) => void
	}
	let { quotes, selected, stale, from, to, canEvm, impact, refused, failed, open = $bindable(), symbolOf, tokenFor, onselect }: Props = $props()

	/** Price impact from here is in warning colours, and from the next in destructive ones. */
	const IMPACT_WARN = 0.01
	const IMPACT_BAD = 0.05

	let inverted = $state(false)

	const usable = (q: Quote) => !q.needsEvm || canEvm
	const best = $derived(quotes[0])
	const rate = $derived.by(() => {
		const inHuman = Number(toHuman(selected.amountIn, from.decimals))
		const outHuman = Number(toHuman(selected.amountOut, to.decimals))
		if (!inHuman || !outHuman) return undefined
		return inverted ? `1 ${to.symbol} = ${fmtPrice(inHuman / outHuman)} ${from.symbol}` : `1 ${from.symbol} = ${fmtPrice(outHuman / inHuman)} ${to.symbol}`
	})
	/** How much less a route pays than the best one, as a fraction. */
	const behind = (q: Quote) => (best && best.amountOut > 0n ? Number(((best.amountOut - q.amountOut) * 1_000_000n) / best.amountOut) / 1_000_000 : 0)
	/** The best route's lead over the next one that pays something, when it's worth a line. */
	const lead = $derived.by(() => {
		const next = quotes[1]
		if (!best || !next) return undefined
		const more = leadOver(best.amountOut, next.amountOut)
		return more >= LEAD_SHOWN ? { more, name: next.name } : undefined
	})
	const feeToken = $derived(selected.fee ? tokenFor(selected.fee.denom) : undefined)

	/** "Choice", "Helix order book", "2 routes": the venue, or how many ways the input is split. */
	function routeText(q: Quote): string {
		const paths = q.paths?.length ?? 0
		return paths > 1 ? `${paths} routes` : q.name
	}
	const ICONS: Record<VenueId, typeof ExchangeIcon> = { choice: ExchangeIcon, clmm: ExchangeIcon, helix: StackIcon, spot: StackIcon, curve: SeedlingIcon, wrap: SwapIcon }
	const RouteIcon = $derived((selected.paths?.length ?? 0) > 1 ? MergeIcon : ICONS[selected.venue])

	/** Each path's share, its tokens and the venues it goes through, for the route's info tip. */
	const pathText = $derived(
		(selected.paths ?? [])
			.map((p) => {
				const tokens = [p.hops[0]!.tokenIn, ...p.hops.map((h) => h.tokenOut)].map(symbolOf).join(' → ')
				const venues = [...new Set(p.hops.map((h) => h.venue))].join(', ')
				return `${fmtPct(p.shareBps / 10_000, 0)} ${tokens} (${venues})`
			})
			.join('; '),
	)

	const quiet = 'hover:text-foreground focus-visible:ring-ring rounded-sm outline-none transition-colors duration-100 focus-visible:ring-2'
</script>

<div class={['text-xs leading-4 transition-opacity duration-150', stale && 'opacity-60']} aria-busy={stale}>
	<div class="flex h-8 items-center justify-between gap-3 px-3">
		<button type="button" class={['min-w-0 truncate tabular-nums', quiet]} title="Turn round" onclick={() => (inverted = !inverted)}>{rate ?? ''}</button>
		<button type="button" class={['text-muted-foreground flex shrink-0 items-center gap-1.5', quiet]} aria-expanded={open} onclick={() => (open = !open)}>
			<RouteIcon class="size-3.5" aria-hidden="true" />
			<span>{routeText(selected)}</span>
			<ChevronIcon class={['size-4 transition-transform duration-150', open && 'rotate-180']} aria-hidden="true" />
		</button>
	</div>

	{#if open}
		<div class="flex flex-col gap-2 border-t px-3 pt-2 pb-2.5" transition:slide={{ duration: ms(150) }}>
			<dl class="rows">
				{#if impact !== undefined && selected.slippage}
					<div>
						<dt>Price impact</dt>
						<dd class={[impact >= IMPACT_BAD ? 'text-destructive' : impact >= IMPACT_WARN && 'text-warning']}>{impact < 0.0001 ? '<0.01%' : fmtPct(impact)}</dd>
					</div>
				{/if}
				{#if selected.worstPrice}
					<!-- A market order can fill partly: a worst price says what it promises, a minimum received would not. -->
					<div>
						<dt>
							Worst price
							<InfoTip label="About Helix market orders" text="A market order on Helix fills what the book has within your slippage. Any unfilled part stays in your wallet." />
						</dt>
						<dd>{selected.worstPrice}</dd>
					</div>
				{:else if selected.slippage}
					<div>
						<dt>Minimum received</dt>
						<dd>{fmtRaw(selected.minOut, to.decimals, 6)} {to.symbol}</dd>
					</div>
				{/if}
				{#if selected.fee && feeToken}
					<div>
						<dt>Fee</dt>
						<dd>{fmtRaw(selected.fee.amount, feeToken.decimals, 6)} {feeToken.symbol}</dd>
					</div>
				{/if}
				<div>
					<dt>
						Network fee
						<InfoTip label="About the network fee" text="An estimate, paid in INJ: a swap uses a few million gas at most, at 0.00000016 INJ each. An approval first costs about as much again." />
					</dt>
					<dd>&lt;0.001 INJ</dd>
				</div>
			</dl>

			<div class="flex flex-col">
				<p class="text-muted-foreground flex items-center gap-1 pb-1">Route{#if pathText}<InfoTip label="Route details" text={pathText} />{/if}</p>
				<!-- Each venue's answer, best first: pick one to swap with. Rows span the details (-mx-3), their text stays in line.
				     ui-sdk adds a hidden input after each radio, so :last-child can't find the last row: each has its line on top. -->
				<RadioGroup aria-label="Venues" value={selected.venue} onValueChange={(v) => v && onselect(v as VenueId)} class="-mx-3 flex flex-col gap-0">
					{#each quotes as q (q.venue)}
						<Radio value={q.venue} disabled={!usable(q)}>
							{#snippet render({ props, state })}
								<button
									{...props}
									class={[
										// ui-sdk styles a radio as a round dot (shape, border, colours): undone here, so the row is a plain row.
										'text-foreground data-checked:border-border flex h-8 w-full items-center gap-2 rounded-none border-x-0 border-t border-b-0 bg-transparent px-3 text-left text-xs tabular-nums transition-colors duration-100 outline-none focus-visible:bg-foreground/[0.04] disabled:opacity-60',
										!state.checked && 'hover:bg-foreground/[0.04]',
									]}
								>
									<span class="flex w-3.5 shrink-0">{#if state.checked}<CheckIcon class="size-3.5" aria-hidden="true" />{/if}</span>
									<span class={['min-w-0 flex-1 truncate', state.checked && 'font-medium']}>{q.name}</span>
									<span class="shrink-0 text-right">{fmtRaw(q.amountOut, to.decimals)} {to.symbol}</span>
									<span class="text-muted-foreground w-[4.5rem] shrink-0 text-right">
										{#if !usable(q)}EVM only{:else if q === best}Best{:else}−{fmtPct(behind(q))}{/if}
									</span>
								</button>
							{/snippet}
						</Radio>
					{/each}
					{#each refused as r (r.venue)}
						<div class="flex min-h-8 items-start gap-2 border-t px-3 py-2">
							<span class="w-3.5 shrink-0"></span>
							<span class="min-w-0 flex-1">{r.name} <span class="text-warning">refused: {r.reason}</span></span>
						</div>
					{/each}
				</RadioGroup>
				{#if lead}<p class="text-muted-foreground border-t pt-2 -mx-3 px-3">{fmtPct(lead.more)} more than {lead.name}</p>{/if}
				{#if failed.length}<p class="text-muted-foreground border-t pt-2 -mx-3 px-3">Couldn’t reach {failed.join(' and ')}, so its price isn’t compared.</p>{/if}
			</div>
		</div>
	{/if}
</div>
