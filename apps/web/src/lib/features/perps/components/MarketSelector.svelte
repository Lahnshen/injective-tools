<script lang="ts">
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import StarFillIcon from '$lib/icons/star-fill.svelte'
	import StarIcon from '$lib/icons/star-line.svelte'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import ArrowUpIcon from '$lib/icons/arrow-up-s-line.svelte'
	import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/svelte/popover'
	import { MediaQuery } from 'svelte/reactivity'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fmtPrice, fmtUsd } from '$lib/format'
	import MarketIcon from '$lib/features/trade/components/MarketIcon.svelte'
	import { pairName, volumeUsd, type Summary } from '$lib/features/trade/markets'
	import { favourites, toggleFavourite } from '../favourites.svelte'
	import { isCoin, type PerpMarket } from '../markets'

	// The market button of the market bar (icon, pair, max leverage, chevron) and what it opens: a panel dropping from it
	// (a dialog on a phone) with every perp market. Search on top (typing filters at once; ↑ ↓ and Enter pick), tabs
	// Favourites | All | Crypto | Stocks and more ("Other" on a phone; perps/markets.ts isCoin), rows of 32px with a star, the pair and its max
	// leverage, price, 24h change and 24h volume, busiest first; the headers sort. Only the rows in view are drawn.
	// Props: market (the open one), markets, summaries, onselect(id).
	interface Props {
		market: PerpMarket
		markets: PerpMarket[]
		summaries: Record<string, Summary>
		onselect: (id: string) => void
	}
	let { market, markets, summaries, onselect }: Props = $props()

	const ROW = 32
	const phone = new MediaQuery('(max-width: 39.99rem)')

	let open = $state(false)
	let query = $state('')
	let tab = $state('all')
	let sort = $state<{ key: 'market' | 'price' | 'change' | 'volume'; down: boolean }>({ key: 'volume', down: true })
	let active = $state(0)
	let scrollTop = $state(0)
	let viewHeight = $state(0)
	let list = $state<HTMLDivElement>()

	// Each time it opens, it starts from the top of the whole list, the open market's tab kept.
	$effect(() => {
		if (!open) return
		query = ''
		active = 0
		scrollTop = 0
		if (tab === 'favourites' && !favourites.size) tab = 'all'
	})

	const TABS = $derived([
		{ value: 'favourites', label: 'Favourites', count: favourites.size || undefined },
		{ value: 'all', label: 'All' },
		{ value: 'crypto', label: 'Crypto' },
		{ value: 'other', label: phone.current ? 'Other' : 'Stocks and more' },
	])

	const usd = (m: PerpMarket) => volumeUsd(m, summaries) ?? -1
	const rows = $derived.by(() => {
		if (!open) return []
		const q = query.trim().toLowerCase()
		const out = markets.filter((m) => {
			if (tab === 'favourites' && !favourites.has(m.id)) return false
			if (tab === 'crypto' && !isCoin(m)) return false
			if (tab === 'other' && isCoin(m)) return false
			return !q || pairName(m).toLowerCase().includes(q) || m.baseName.toLowerCase().includes(q)
		})
		const by = {
			market: (a: PerpMarket, b: PerpMarket) => a.ticker.localeCompare(b.ticker),
			price: (a: PerpMarket, b: PerpMarket) => (summaries[a.id]?.price ?? -1) - (summaries[b.id]?.price ?? -1),
			change: (a: PerpMarket, b: PerpMarket) => (summaries[a.id]?.change ?? -Infinity) - (summaries[b.id]?.change ?? -Infinity),
			volume: (a: PerpMarket, b: PerpMarket) => usd(a) - usd(b),
		}[sort.key]
		return out.sort((a, b) => (sort.down ? by(b, a) : by(a, b)) || usd(b) - usd(a))
	})
	// A new search or tab starts at the top.
	$effect(() => {
		void [query, tab, sort]
		active = 0
		list?.scrollTo({ top: 0 })
	})

	// The rows in view, and a few around them.
	const first = $derived(Math.max(0, Math.floor(scrollTop / ROW) - 4))
	const shown = $derived(rows.slice(first, first + Math.ceil(viewHeight / ROW) + 8))

	function pick(m: PerpMarket | undefined) {
		if (!m) return
		open = false
		if (m.id !== market.id) onselect(m.id)
	}

	function keys(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault()
			return pick(rows[active])
		}
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
		event.preventDefault()
		active = Math.max(0, Math.min(rows.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)))
		// Keep it in view.
		if (!list) return
		const top = active * ROW
		if (top < list.scrollTop) list.scrollTop = top
		else if (top + ROW > list.scrollTop + list.clientHeight) list.scrollTop = top + ROW - list.clientHeight
	}

	function sortBy(key: typeof sort.key) {
		sort = sort.key === key ? { key, down: !sort.down } : { key, down: key !== 'market' }
	}

	const grid = 'grid grid-cols-[1.5rem_minmax(0,1fr)_4.5rem_3.75rem] items-center gap-x-2 pr-3 pl-1.5 max-sm:pr-4 max-sm:pl-2.5 sm:grid-cols-[1.5rem_minmax(0,1fr)_6rem_4.5rem_5.5rem] sm:gap-x-3'
	const buttonClass =
		'hover:bg-foreground/[0.05] data-open:bg-foreground/[0.05] focus-visible:ring-ring flex h-8 min-w-0 shrink-0 items-center gap-2 rounded-md border-0 bg-transparent pr-1.5 pl-1.5 outline-none transition-colors duration-100 focus-visible:ring-2'
</script>

{#snippet face()}
	<MarketIcon {market} />
	<span class="truncate font-medium">{pairName(market)}</span>
	<Badge>{market.maxLeverage}x</Badge>
	<ChevronDownIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
{/snippet}

{#snippet header(key: typeof sort.key, label: string, className = '')}
	<button
		type="button"
		class={['hover:text-foreground inline-flex items-center gap-0.5 transition-colors', key !== 'market' && 'justify-self-end', sort.key === key && 'text-foreground', className]}
		aria-label="Sort by {label}"
		onclick={() => sortBy(key)}
	>
		{label}{#if sort.key === key}{#if sort.down}<ArrowDownIcon class="size-3" aria-hidden="true" />{:else}<ArrowUpIcon class="size-3" aria-hidden="true" />{/if}{/if}
	</button>
{/snippet}

{#snippet body()}
	<div class="flex shrink-0 flex-col gap-2 px-3 pt-3 pb-2 max-sm:px-4 max-sm:pt-0">
		<SearchField
			bind:value={query}
			placeholder="Search markets"
			size="sm"
			data-autofocus
			autocomplete="off"
			spellcheck="false"
			role="combobox"
			aria-expanded="true"
			aria-controls="perp-markets"
			aria-activedescendant={rows[active] ? `perp-market-${active}` : undefined}
			onkeydown={keys}
		/>
		<SegmentedTabs bind:value={tab} options={TABS} label="Which markets" size="sm" class="self-start max-sm:w-full max-sm:auto-cols-auto" />
	</div>
	<div class={[grid, 'text-muted-foreground bg-band h-7 shrink-0 border-y text-[11px]']}>
		<span></span>
		{@render header('market', 'Market', 'justify-self-start')}
		{@render header('price', 'Price')}
		{@render header('change', '24h')}
		{@render header('volume', 'Volume', 'max-sm:hidden')}
	</div>
	<div bind:this={list} bind:clientHeight={viewHeight} class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
		{#if !rows.length}
			<p class="text-muted-foreground py-8 text-center text-xs">{tab === 'favourites' && !query.trim() ? 'No favourites yet' : 'No market matches'}</p>
		{/if}
		<div id="perp-markets" role="listbox" aria-label="Perp markets" class="relative" style:height="{rows.length * ROW}px">
			{#each shown as m, i (m.id)}
				{@const index = first + i}
				{@const s = summaries[m.id]}
				{@const volume = volumeUsd(m, summaries)}
				{@const starred = favourites.has(m.id)}
				<!-- svelte-ignore a11y_click_events_have_key_events: the search field's arrows and Enter pick, like a combobox's. -->
				<div
					id="perp-market-{index}"
					role="option"
					tabindex="-1"
					aria-selected={index === active}
					class={[grid, 'absolute inset-x-0 h-8 cursor-pointer text-xs tabular-nums', index === active ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]']}
					style:top="{index * ROW}px"
					onpointermove={() => (active = index)}
					onclick={() => pick(m)}
				>
					<button
						type="button"
						class={['focus-visible:ring-ring flex size-6 items-center justify-center rounded-sm outline-none focus-visible:ring-2', starred ? 'text-warning' : 'text-muted-foreground/60 hover:text-foreground']}
						aria-label={starred ? `Remove ${pairName(m)} from favourites` : `Add ${pairName(m)} to favourites`}
						aria-pressed={starred}
						onclick={(e) => {
							e.stopPropagation()
							toggleFavourite(m.id)
						}}
					>
						{#if starred}<StarFillIcon class="size-3.5" aria-hidden="true" />{:else}<StarIcon class="size-3.5" aria-hidden="true" />{/if}
					</button>
					<span class="flex min-w-0 items-center gap-2">
						<MarketIcon market={m} />
						<span class={['truncate text-[13px]', m.id === market.id ? 'font-medium' : '']}>{pairName(m)}</span>
						<span class="text-muted-foreground shrink-0 text-[11px]">{m.maxLeverage}x</span>
					</span>
					<span class="truncate text-right">{fmtPrice(s?.price)}</span>
					<Change value={s?.change} class="justify-end" />
					<span class="text-muted-foreground truncate text-right max-sm:hidden">{volume !== undefined ? fmtUsd(volume, { compact: true }) : '–'}</span>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

{#if phone.current}
	<button type="button" class={buttonClass} aria-haspopup="dialog" aria-label="Change market: {pairName(market)}" onclick={() => (open = true)}>{@render face()}</button>
	<Modal bind:open title="Markets" size="lg" class="h-[min(100dvh-2rem,40rem)]" bodyClass="flex min-h-0 flex-1 flex-col">
		{@render body()}
	</Modal>
{:else}
	<Popover bind:open>
		<PopoverTrigger class={buttonClass} aria-label="Change market: {pairName(market)}">{@render face()}</PopoverTrigger>
		<PopoverContent
			side="bottom"
			align="start"
			sideOffset={6}
			initialFocus="[data-autofocus]"
			class="overlay flex h-[28rem] max-h-[calc(100dvh-4rem)] w-[40rem] max-w-[calc(100vw-1rem)] origin-(--transform-origin) flex-col gap-0 overflow-hidden p-0 transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
		>
			{@render body()}
		</PopoverContent>
	</Popover>
{/if}
