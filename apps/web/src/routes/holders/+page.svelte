<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import Card from '$lib/components/Card.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import Section from '$lib/components/Section.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import { Button } from '$lib/components/ui/button'
	import { readAddresses } from '$lib/features/holders/addresses'
	import FilterMenu, { type FilterInput } from '$lib/features/holders/components/FilterMenu.svelte'
	import HolderTable from '$lib/features/holders/components/HolderTable.svelte'
	import SendDialog from '$lib/features/holders/components/SendDialog.svelte'
	import Spread from '$lib/features/holders/components/Spread.svelte'
	import { dustLine, filterHolders, holdersCsv, MAX_HOLDERS, median, shareOf, sum, topSum, type Filters } from '$lib/features/holders/holders'
	import { kindOf } from '$lib/features/holders/kinds'
	import { holderRead as read } from '$lib/features/holders/reader.svelte'
	import { download } from '$lib/features/multisend/components/files'
	import { parseAccount } from '$lib/features/portfolio/address'
	import { fmtAmount, fmtPct, fmtSmall, fmtUsd, toBase, toHuman } from '$lib/format'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import GroupIcon from '$lib/icons/group-line.svelte'
	import { resolveTokens, tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'

	// /holders?token=<denom>: who holds a token, read from the chain page by page (features/holders/read.ts), with how it's
	// spread, a list to search and filter, and that list as a CSV or handed to Multisend. Opened with a token, it starts by
	// itself; opened again, it shows the last list at once.
	const FROM = 'Token holders'

	const wanted = $derived(page.url.searchParams.get('token') ?? '')
	let chosen = $state(read.denom || page.url.searchParams.get('token') || '')

	// A token in the address (a link, Back, a reload) is read, unless it's the one already read or being read.
	$effect(() => {
		if (!wanted || wanted === read.denom) return
		chosen = wanted
		void read.start(wanted)
	})

	function start() {
		if (!chosen) return
		if (chosen !== wanted) {
			const url = new URL(page.url.href)
			url.searchParams.set('token', chosen)
			void goto(url, { replace: true, reset: false })
		}
		void read.start(chosen)
	}

	// An unlisted denom pasted in: its symbol and decimals come from the chain.
	$effect(() => {
		if (chosen) void resolveTokens([chosen]).catch(() => {})
	})

	const denom = $derived(read.denom || chosen)
	const token = $derived(tokenOf(denom))
	const reading = $derived(read.status === 'reading')
	const ended = $derived(read.status === 'done' || read.status === 'stopped' || (read.status === 'failed' && !read.final && read.holders.length > 0))
	const holders = $derived(read.holders)
	const held = $derived(sum(holders))
	/** What shares are of: the supply when it's known, else what the holders read hold. */
	const whole = $derived(read.supply || held)
	const price = $derived(tokens.prices[denom])
	const worth = $derived(price !== undefined && held ? usdValue(denom, held) : undefined)
	const unit = (raw: bigint) => `${fmtSmall(toHuman(raw, token.decimals))} ${token.symbol}`

	// --- Filters and search ---
	let input = $state<FilterInput>({ min: '', contracts: false, modules: true, without: '' })
	const without = $derived(input.without.trim() ? new Set(readAddresses(input.without).accounts.map((a) => a.injective)) : new Set<string>())
	const filters = $derived<Filters>({ min: toBase(input.min, token.decimals) ?? 0n, contracts: input.contracts, modules: input.modules, without })
	const chips = $derived(
		[
			filters.min > 0n && { id: 'min', label: `At least ${fmtAmount(input.min)} ${token.symbol}`, clear: () => (input.min = '') },
			input.contracts && { id: 'contracts', label: 'No contracts', clear: () => (input.contracts = false) },
			input.modules && { id: 'modules', label: 'No modules or burns', clear: () => (input.modules = false) },
			without.size > 0 && { id: 'without', label: `${without.size.toLocaleString('en-US')} left out`, clear: () => (input.without = '') },
		].filter((c) => !!c),
	)
	/** Who the filters keep: what's downloaded or sent. */
	const selected = $derived(filterHolders(holders, filters, kindOf))

	let search = $state('')
	const rows = $derived.by(() => {
		const q = search.trim().toLowerCase()
		if (!q) return selected
		const exact = parseAccount(q)?.injective
		return selected.filter((h) => (exact ? h.address === exact : h.address.includes(q)))
	})

	let sending = $state(false)
	const save = () => download(`${token.symbol.replace(/[^\w.-]+/g, '_') || 'token'}-holders.csv`, holdersCsv(selected, token.decimals, whole))
</script>

<svelte:head><title>Token holders · Injective Tools</title></svelte:head>

<PageHeader title="Token holders" />

<div class="mx-auto flex w-full max-w-7xl flex-col gap-3">
	<Card class="relative" bodyClass="p-0">
		<form
			class="flex gap-2 p-3"
			onsubmit={(e) => {
				e.preventDefault()
				if (reading) read.stop()
				else start()
			}}
		>
			<div class="min-w-0 flex-1"><TokenSelect field bind:value={chosen} label="Choose a token" /></div>
			{#if reading}
				<Button type="submit" variant="outline" class="w-32">Stop</Button>
			{:else}
				<Button type="submit" class="w-32" disabled={!chosen}>Read holders</Button>
			{/if}
		</form>
		{#if read.status === 'failed' && !read.final && read.page}
			<div class="flex h-9 items-center border-t px-3"><LoadError what="page {read.page + 1}" error={read.error} onretry={() => void read.retry()} /></div>
		{/if}
		{#if reading}<span class="indeterminate" aria-hidden="true"></span>{/if}
	</Card>

	{#if read.status === 'failed' && (read.final || !read.holders.length)}
		{#if read.final}
			<Notice tone="warning">{read.error}</Notice>
		{:else if !read.page}
			<Section><LoadError what={read.error.startsWith('Blockscout') ? `the holders: ${read.error}` : 'the holders'} error={read.error} onretry={() => void read.retry()} /></Section>
		{/if}
	{:else if read.status === 'idle'}
		<Section><EmptyState icon={GroupIcon} title="Choose a token" /></Section>
	{:else}
		{#if read.cut}
			<Notice tone="warning">Stopped at {MAX_HOLDERS.toLocaleString('en-US')} holders. They come in address order, so the biggest may be missing.</Notice>
		{/if}

		<Stats>
			<Stat label="Holders" value={(ended ? holders.length : read.count).toLocaleString('en-US')} live={reading} beside={reading ? (read.page ? `Page ${read.page + 1}` : undefined) : ended && !read.complete ? 'Not complete' : undefined} />
			<Stat label="Supply" value={read.supply !== undefined ? unit(read.supply) : '–'} title={read.supply !== undefined ? toHuman(read.supply, token.decimals) : undefined} loading={reading && read.supply === undefined} />
			<Stat label="Held by the top 10" value={fmtPct(shareOf(topSum(holders, 10), whole))} loading={!ended} />
			<Stat label="Median holding" value={unit(median(holders))} title={toHuman(median(holders), token.decimals)} loading={!ended} />
			{#if worth !== undefined || !ended}
				<Stat label="Worth" value={fmtUsd(worth, { compact: true })} info="What the holders listed hold, at today’s price" loading={!ended} />
			{/if}
		</Stats>

		<div class="grid items-start gap-3 lg:grid-cols-[2fr_1fr]">
			<Section stack class="@container">
				{#snippet header()}
					<div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 py-1.5">
						<h2 class="leading-5 font-medium">Holders{#if ended}<span class="text-muted-foreground ml-1.5 font-normal tabular-nums">{rows.length.toLocaleString('en-US')}</span>{/if}</h2>
						<!-- Only where they fit on the bar's one line: the Filter button says how many are on. -->
						{#each chips as chip (chip.id)}
							<span class="bg-foreground/[0.06] text-muted-foreground -my-0.5 inline-flex h-5 items-center gap-0.5 rounded-sm pr-0.5 pl-1.5 text-xs @max-[40rem]:hidden">
								{chip.label}
								<button type="button" class="hover:text-foreground focus-visible:ring-ring inline-flex size-4 items-center justify-center rounded-sm outline-none focus-visible:ring-2" aria-label="Remove filter: {chip.label}" onclick={chip.clear}>
									<CloseIcon class="size-3" aria-hidden="true" />
								</button>
							</span>
						{/each}
					</div>
				{/snippet}
				{#snippet actions()}
					<SearchField bind:value={search} placeholder="Search an address" size="sm" mono class="w-full sm:w-44 xl:w-56" />
					<FilterMenu bind:value={input} symbol={token.symbol} decimals={token.decimals} active={chips.length} without={without.size} />
				{/snippet}

				<HolderTable {rows} {whole} largest={holders[0]?.amount ?? 0n} decimals={token.decimals} me={wallet.injectiveAddress} loading={!ended} empty={holders.length ? 'No holder matches' : 'No holders'} />

				{#if ended && selected.length}
					<div class="bg-band flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-3 py-1.5">
						<span class="text-xs"><span class="tabular-nums">{selected.length.toLocaleString('en-US')}</span> selected</span>
						<div class="flex gap-1.5">
							<Button variant="outline" size="sm" onclick={save}>Download CSV</Button>
							<Button size="sm" onclick={() => (sending = true)}>Send to them</Button>
						</div>
					</div>
				{/if}
			</Section>

			<Spread
				{holders}
				{whole}
				dust={dustLine(price, token.decimals, whole)}
				dustNote={price ? 'Worth less than $1' : 'Less than a millionth of the supply'}
				decimals={token.decimals}
				loading={!ended}
			/>
		</div>
	{/if}
</div>

<SendDialog bind:open={sending} recipients={selected} by={token.symbol} from={FROM} />

<style>
	/* Reading: a thin line runs along the bottom of the box, for as long as it takes. Reduced motion stills it (app.css). */
	.indeterminate {
		position: absolute;
		inset-inline: 0;
		bottom: 0;
		height: 1px;
		overflow: hidden;
	}
	.indeterminate::after {
		content: '';
		position: absolute;
		inset-block: 0;
		width: 30%;
		background: var(--foreground);
		animation: run 1.1s ease-in-out infinite;
	}
	@keyframes run {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(340%);
		}
	}
</style>
