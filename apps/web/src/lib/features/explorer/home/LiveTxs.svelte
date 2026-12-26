<script lang="ts" module>
	import type { LiveKind } from './types'

	/** The list's tabs, and the kinds each asks the API for. */
	export type Tab = 'all' | 'trading' | 'transfers' | 'evm' | 'contracts'
	export const TABS: { value: Tab; label: string; kinds?: LiveKind[] }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'trading', label: 'Trading', kinds: ['perps', 'spot'] },
		{ value: 'transfers', label: 'Transfers', kinds: ['transfer'] },
		{ value: 'evm', label: 'EVM', kinds: ['evm'] },
		{ value: 'contracts', label: 'Contracts', kinds: ['contract'] },
	]
</script>

<script lang="ts">
	// The latest transactions, one 36px line each (two on a phone): what it does, the coin sent, who sent it, its age; the
	// row opens it. An answer brings up to 40 new ones every few seconds: they come in one at a time, evenly until the next
	// answer, each sliding in at the top while the last slides out under the box's edge. While the pointer or the focus is on the list it holds
	// still ("Paused"); on leaving, it goes on from the newest. "All" leaves out the relayers' price feeds unless there's
	// nothing else.
	// Props: answer (the latest answer for the tab), bind:tab, error + onretry (the list's source failed), every (ms
	// between answers).
	import { untrack } from 'svelte'
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import PulseIcon from '$lib/icons/pulse-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtRaw, short } from '$lib/format'
	import { ms } from '$lib/motion'
	import { copycat } from '$lib/tokens/copycat'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { clock } from '../clock.svelte'
	import { LINK, ROW_LINK, addressPath, txPath } from '../links'
	import { txIcon } from '../tx-icon'
	import { drip } from './drip'
	import type { Live, LiveTx } from './types'

	interface Props {
		answer: Live | undefined
		tab: Tab
		error: string
		onretry: () => void
		every: number
	}
	let { answer, tab = $bindable(), error, onretry, every }: Props = $props()

	const ROWS = 10
	/** A message's module, for the icon when the label's words don't pick one. */
	const MODULE: Partial<Record<LiveKind, string>> = { evm: 'injective.evm', contract: 'cosmwasm', perps: 'injective.exchange', spot: 'injective.exchange', bridge: 'ibc' }

	const time = clock()
	type Row = { tx: LiveTx; fresh: boolean }
	let rows = $state.raw<Row[]>([])
	let held = $state(false)
	let shownTab: Tab | undefined
	let timers: ReturnType<typeof setTimeout>[] = []

	const listed = (a: Live) => {
		if (tab !== 'all') return a.txs
		const busy = a.txs.filter((t) => t.kind !== 'oracle')
		return busy.length ? busy : a.txs
	}
	/** One more than fits: it's out of sight, so the row above it slides away rather than vanish. */
	const KEPT = ROWS + 1
	/** The newest to start with; "All" tops up with price feeds when there are fewer others, so the list is full. */
	const firstRows = (a: Live) => {
		const chosen = listed(a).slice(0, KEPT)
		if (chosen.length < KEPT) chosen.push(...a.txs.filter((t) => !chosen.includes(t)).slice(0, KEPT - chosen.length))
		return chosen.sort((x, y) => y.n - x.n)
	}
	const stopDrip = () => {
		timers.forEach(clearTimeout)
		timers = []
	}
	/** The newest at once: on a first answer, another tab, or after a pause. */
	const reset = (a: Live) => {
		rows = firstRows(a).map((tx) => ({ tx, fresh: false }))
		shownTab = tab
	}

	$effect(() => {
		const a = answer
		const current = tab
		untrack(() => {
			stopDrip()
			if (!a) {
				if (shownTab !== current) rows = []
				return
			}
			if (held) return
			if (shownTab !== current || !rows.length) return reset(a)
			const now = Date.now()
			for (const { item, at } of drip(listed(a), rows[0].tx.n, every, now)) {
				timers.push(setTimeout(() => (rows = [{ tx: item, fresh: true }, ...rows].slice(0, KEPT)), at - now))
			}
		})
	})
	$effect(() => stopDrip)

	function hold() {
		held = true
		stopDrip()
	}
	function release(event?: FocusEvent) {
		if (event && (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return
		held = false
		if (answer) reset(answer)
	}

	const coinOf = (tx: LiveTx) => {
		if (!tx.coin) return undefined
		const token = tokenOf(tx.coin.denom)
		return { amount: fmtRaw(tx.coin.amount, token.decimals), symbol: token.symbol, copycat: copycat(token) }
	}
</script>

<Section>
	{#snippet header()}
		<SegmentedTabs bind:value={tab} options={TABS} label="Transactions" size="text" />
	{/snippet}
	{#snippet actions()}
		{#if held}<span class="text-muted-foreground text-xs">Paused</span>{/if}
	{/snippet}
	{#if error && !rows.length}
		<LoadError what="the transactions" {error} {onretry} class="h-[360px]" />
	{:else if answer && !rows.length}
		<EmptyState icon={PulseIcon} title="Nothing lately" class="h-[360px]" />
	{:else}
		<ul role="presentation" class="steady h-[440px] overflow-clip sm:h-[360px]" onpointerenter={hold} onpointerleave={() => release()} onfocusin={hold} onfocusout={release}>
			{#if rows.length}
				{#each rows as { tx, fresh }, i (tx.hash)}
					{@const coin = coinOf(tx)}
					<li
						inert={i >= ROWS}
						class={['hover:bg-foreground/[0.04] relative flex h-11 items-center gap-3 border-t px-3 first:border-0 sm:h-9', fresh && 'arrive']}
						animate:flip={{ duration: ms(200) }}
						in:fade={{ duration: ms(200) }}
					>
						<IconTile icon={txIcon(tx.label, MODULE[tx.kind])} size="sm" />
						<div class="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
							<span class="flex min-w-0 flex-1 items-baseline gap-1.5 leading-4">
								<a href={txPath(tx.hash)} class={[ROW_LINK, 'truncate font-medium']} title={tx.hash}>{tx.label}</a>
								{#if tx.more}<span class="text-muted-foreground shrink-0 text-xs tabular-nums">+{tx.more}</span>{/if}
								{#if tx.failed}<Badge tone="destructive">Failed</Badge>{/if}
							</span>
							{#if coin}
								<span class={['w-32 shrink-0 truncate text-right tabular-nums max-xl:hidden', coin.copycat && 'text-warning']} title={coin.copycat ? `Not the listed ${coin.symbol}` : undefined}>
									{coin.amount} <span class={coin.copycat ? undefined : 'text-muted-foreground'}>{coin.symbol}</span>
								</span>
							{:else}
								<span class="w-32 shrink-0 max-xl:hidden"></span>
							{/if}
							{#if tx.sender}
								<a href={addressPath(tx.sender)} class={[LINK, 'text-muted-foreground relative z-10 w-fit shrink-0 font-mono text-[11px] leading-4 sm:w-28']} title={tx.sender}>{short(tx.sender, 8, 4)}</a>
							{:else}
								<span class="w-28 shrink-0 max-sm:hidden"></span>
							{/if}
						</div>
						<span class="text-muted-foreground w-8 shrink-0 text-right text-xs tabular-nums" title={fmtExactTime(tx.time)}>{fmtAge(tx.time, time.now)}</span>
					</li>
				{/each}
			{:else}
				{#each { length: ROWS }, i (i)}
					<li class="flex h-11 items-center gap-3 border-t px-3 first:border-0 sm:h-9" aria-hidden="true">
						<span class="skeleton size-6 shrink-0 rounded-sm"></span>
						<span class="flex-1"><span class="skeleton block h-3 w-32 max-w-full"></span></span>
						<span class="skeleton h-3 w-24 max-sm:hidden"></span>
						<span class="skeleton h-3 w-6"></span>
					</li>
				{/each}
			{/if}
		</ul>
	{/if}
</Section>
