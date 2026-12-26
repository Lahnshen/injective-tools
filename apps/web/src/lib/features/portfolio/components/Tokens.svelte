<script lang="ts">
	import { flip } from 'svelte/animate'
	import { createTooltipController, Tooltip, TooltipContent, type TooltipContentState } from '@ui-sdk/svelte/tooltip'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import Spark from '$lib/components/charts/Spark.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import Section from '$lib/components/Section.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import ArrowDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import ArrowUpIcon from '$lib/icons/arrow-up-s-line.svelte'
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import { fmtPrice, fmtUsd } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import { resource } from '$lib/resource.svelte'
	import { copycat } from '$lib/tokens/copycat'
	import { dayChange, keepDays } from '$lib/tokens/day.svelte'
	import type { TokenKind } from '$lib/tokens/types'
	import type { ActionKind } from '../actions'
	import type { WalletRow } from '../networth'
	import { loadHistory, MAX_DENOMS } from '../prices'
	import { rowAmount } from './amount'
	import TokenActions from './TokenActions.svelte'

	// Every token in the wallet: token (symbol over name), price over its 24 h change, its week, value over amount. Sorted
	// by value; a column's header sorts by it instead. Balances under $1 and unlisted tokens fold under the last line
	// (remembered); a search shows from 12 tokens on. The connected account's rows show their actions on hover. A phone
	// shows token with its change, and value over amount.
	// Props: rows (walletRows()), loading (first load), error, canAct (the connected account's: row actions),
	// onaction(kind, denom), onretry.
	interface Props {
		rows: WalletRow[]
		loading: boolean
		error: string
		canAct: boolean
		onaction: (kind: ActionKind, denom: string) => void
		onretry: () => void
	}
	let { rows, loading, error, canAct, onaction, onretry }: Props = $props()

	/** Said only where two listed tokens share a symbol (USDC on Peggy and as an ERC-20…). */
	const KINDS: Record<TokenKind, string> = { native: 'Native', evm: 'ERC-20', cw20: 'CW20', ibc: 'IBC', peggy: 'Peggy', factory: 'Tokenfactory', other: '' }
	const SMALL_USD = 1
	const SEARCH_FROM = 12
	const SHOW_ALL_KEY = 'hub-portfolio-show-all'

	function stored(): boolean {
		try {
			return localStorage.getItem(SHOW_ALL_KEY) === '1'
		} catch {
			return false
		}
	}
	let showAll = $state(stored())
	function toggleAll() {
		showAll = !showAll
		try {
			localStorage.setItem(SHOW_ALL_KEY, showAll ? '1' : '0')
		} catch {
			// Storage blocked: the choice lasts for this visit.
		}
	}

	// The day and the week of the listed tokens worth most.
	const denoms = $derived(
		rows
			.filter((r) => r.token.verified)
			.slice(0, MAX_DENOMS)
			.map((r) => r.token.denom)
			.sort(),
	)
	const key = $derived(denoms.length ? denoms.join(',') : undefined)
	keepDays(() => denoms)
	const week = resource(
		() => key && `7d|${key}`,
		(signal) => loadHistory(denoms, '7d', signal),
	)

	type SortKey = 'value' | 'change' | 'name'
	let sort = $state<{ key: SortKey; desc: boolean }>({ key: 'value', desc: true })
	function sortBy(key: SortKey) {
		sort = sort.key === key ? { key, desc: !sort.desc } : { key, desc: key !== 'name' }
	}
	/** What has no figure to sort by goes last, whichever way. */
	function compare(a: number | undefined, b: number | undefined, desc: boolean) {
		if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1
		return desc ? b - a : a - b
	}
	const sorted = $derived.by(() => {
		const { key, desc } = sort
		if (key === 'value') return desc ? rows : [...rows].sort((a, b) => compare(a.usd, b.usd, false) || a.amount - b.amount)
		if (key === 'change') return [...rows].sort((a, b) => compare(dayChange(a.token.denom), dayChange(b.token.denom), desc))
		return [...rows].sort((a, b) => a.token.symbol.localeCompare(b.token.symbol) * (desc ? -1 : 1))
	})

	let query = $state('')
	const searching = $derived(rows.length >= SEARCH_FROM && query.trim() !== '')
	// A balance without a price isn't "small": its value is unknown. INJ always shows (it pays for gas).
	const folded = (r: WalletRow) => r.token.denom !== INJ_DENOM && (!r.token.verified || (r.usd !== undefined && r.usd < SMALL_USD))
	const foldedCount = $derived(rows.filter(folded).length)
	const unlistedCount = $derived(rows.filter((r) => !r.token.verified).length)
	const shown = $derived.by(() => {
		if (searching) {
			const q = query.trim().toLowerCase()
			return sorted.filter((r) => [r.token.symbol, r.token.name, r.token.denom].some((s) => s.toLowerCase().includes(q)))
		}
		return showAll ? sorted : sorted.filter((r) => !folded(r))
	})
	const foldLabel = $derived(
		showAll ? 'Show less'
		: unlistedCount ? `Show ${foldedCount} small and unlisted`
		: `Show ${foldedCount} small balance${foldedCount === 1 ? '' : 's'}`,
	)
	const dupes = $derived.by(() => {
		const seen = new Map<string, number>()
		for (const r of rows) seen.set(r.token.symbol, (seen.get(r.token.symbol) ?? 0) + 1)
		return seen
	})

	const tooltip = createTooltipController<string>()
	const th = 'px-3 font-normal'
	const sortButton = 'hover:text-foreground focus-visible:ring-ring flex h-8 items-center gap-0.5 rounded-sm outline-none transition-colors duration-100 focus-visible:ring-2'
</script>

{#snippet sortHeader(key: SortKey, label: string, right: boolean, title?: string)}
	<button type="button" {title} class={[sortButton, right && 'ml-auto flex-row-reverse', sort.key === key && 'text-foreground']} onclick={() => sortBy(key)}>
		{label}
		{#if sort.key === key}
			{#if sort.desc}<ArrowDownIcon class="size-3.5" aria-hidden="true" />{:else}<ArrowUpIcon class="size-3.5" aria-hidden="true" />{/if}
		{:else}
			<span class="size-3.5" aria-hidden="true"></span>
		{/if}
	</button>
{/snippet}

<Section title="Tokens" count={loading ? undefined : rows.length}>
	{#snippet actions()}
		{#if rows.length >= SEARCH_FROM}
			<SearchField size="sm" class="w-44" placeholder="Search tokens" bind:value={query} />
		{/if}
	{/snippet}

	{#if loading}
		<div aria-busy="true" aria-label="Loading">
			<div class="bg-band h-8 border-b"></div>
			{#each { length: 4 }, i (i)}
				<div class="flex h-11 items-center gap-2.5 border-b px-3 last:border-b-0">
					<span class="skeleton size-6 shrink-0 rounded-full"></span>
					<span class="flex flex-1 flex-col gap-1.5"><span class="skeleton h-3 w-14 rounded-sm"></span><span class="skeleton h-2.5 w-24 rounded-sm"></span></span>
					<span class="flex flex-col items-end gap-1.5"><span class="skeleton h-3 w-16 rounded-sm"></span><span class="skeleton h-2.5 w-12 rounded-sm"></span></span>
				</div>
			{/each}
		</div>
	{:else if error && !rows.length}
		<LoadError what="the wallet" {error} {onretry} />
	{:else if !rows.length}
		<EmptyState icon={CoinsIcon} title="No tokens" />
	{:else}
		<table class="w-full table-fixed text-left">
			<thead>
				<tr class="text-muted-foreground h-8 border-b text-xs">
					<th class={th} aria-sort={sort.key === 'name' ? (sort.desc ? 'descending' : 'ascending') : undefined}>{@render sortHeader('name', 'Token', false)}</th>
					<th class={[th, 'hidden w-[22%] sm:table-cell']} aria-sort={sort.key === 'change' ? (sort.desc ? 'descending' : 'ascending') : undefined}>
						{@render sortHeader('change', 'Price', true, 'Sort by the change in 24 hours')}
					</th>
					<th class={[th, 'hidden w-24 text-right xl:table-cell']}>7D</th>
					<th class={['w-[38%] pl-3 font-normal sm:w-[24%]', canAct ? 'pr-1' : 'pr-3']} aria-sort={sort.key === 'value' ? (sort.desc ? 'descending' : 'ascending') : undefined}>
						{@render sortHeader('value', 'Value', true)}
					</th>
					{#if canAct}<th class="w-11 pr-3 sm:w-[6.25rem]"><span class="sr-only">Actions</span></th>{/if}
				</tr>
			</thead>
			<tbody class="steady">
				{#each shown as r (r.token.denom)}
					{@const t = r.token}
					{@const balance = rowAmount(r.raw, t.decimals)}
					{@const change = t.verified ? dayChange(t.denom) : undefined}
					{@const spark = t.verified ? week.value?.prices[t.denom] : undefined}
					{@const fake = copycat(t)}
					<tr class="group h-11 border-b last:border-b-0" animate:flip={{ duration: ms(200) }}>
						<td class="py-1.5 pr-2 pl-3">
							<div class="flex min-w-0 items-center gap-2.5">
								<TokenIcon token={t} size="lg" class="size-6" />
								<div class="min-w-0 leading-4">
									<p class="flex min-w-0 items-center gap-1.5">
										<span class="truncate font-medium" title={t.symbol}>{t.symbol}</span>
										{#if !t.verified && !fake}<Badge tone="warning" title="Not on a verified token list: check the denom">Unlisted</Badge>{/if}
									</p>
									<p class="truncate text-xs" title={t.denom}>
										{#if fake}
											<span class="text-warning">Not the listed {t.symbol}</span>
										{:else}
											<span class="text-muted-foreground max-sm:hidden">
												{r.countedIn ? `Counted in ${r.countedIn}` : (dupes.get(t.symbol) ?? 0) > 1 ? KINDS[t.kind] || t.name : t.name}
											</span>
											{#if change !== undefined}<Change value={change} class="text-xs sm:hidden" />{/if}
										{/if}
									</p>
								</div>
							</div>
						</td>
						<td class="hidden px-3 py-1.5 text-right leading-4 tabular-nums sm:table-cell">
							<p class="truncate">{r.price === undefined ? '' : `$${fmtPrice(r.price)}`}</p>
							<p class="h-4 text-xs">{#if change !== undefined}<Change value={change} />{/if}</p>
						</td>
						<td class="hidden px-3 xl:table-cell">
							{#if spark}<Spark values={spark} class="ml-auto" />{/if}
						</td>
						<td class={['py-1.5 pl-2 text-right leading-4 tabular-nums', canAct ? 'pr-1' : 'pr-3']}>
							<p class={['truncate', r.countedIn && 'text-muted-foreground']}>{r.usd === undefined ? '–' : fmtUsd(r.usd)}</p>
							<p class="text-muted-foreground truncate text-xs" title="{balance.exact} {t.symbol}">{balance.text}<span class="ml-1 sm:hidden">{t.symbol}</span></p>
						</td>
						{#if canAct}
							<td class="pr-3 pl-1">
								<!-- Faint until the row is pointed at, never gone: an empty column looks like a mistake. -->
								<div class="transition-opacity duration-100 sm:opacity-60 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:has-data-open:opacity-100">
									<TokenActions denom={t.denom} symbol={t.symbol} {tooltip} onaction={(kind) => onaction(kind, t.denom)} />
								</div>
							</td>
						{/if}
					</tr>
				{:else}
					<tr><td colspan="5" class="text-muted-foreground h-9 px-3 text-xs">{searching ? 'No token matches' : 'Every token is folded'}</td></tr>
				{/each}
			</tbody>
		</table>
		{#if foldedCount && !searching}
			<More label={foldLabel} aria-expanded={showAll} onclick={toggleAll} />
		{/if}
	{/if}
</Section>

<Tooltip controller={tooltip}>
	<TooltipContent class="tooltip">
		{#snippet children(state: TooltipContentState<string>)}{state.payload ?? ''}{/snippet}
	</TooltipContent>
</Tooltip>
