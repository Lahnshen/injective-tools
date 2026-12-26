<script lang="ts">
	import ArrowRightUpIcon from '$lib/icons/arrow-right-up-line.svelte'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/svelte/select'
	import { flip } from 'svelte/animate'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import More from '$lib/components/More.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import Section from '$lib/components/Section.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtPct } from '$lib/format'
	import { ms } from '$lib/motion'
	import { fmtCommission, injNumber } from '../math'
	import { fmtApr, loadMarket, stake } from '../state.svelte'
	import type { Validator } from '../types'

	// The active validator set, by voting power: rank, name (its website on hover), voting power, commission, APR, Stake.
	// Search and "Sort by" in the title bar; rows glide to their new place when the order changes. The first 25, then all.
	// A row opens the Stake dialog for its validator. On a phone: name with its commission, and APR.
	// Props: onstake(validator).
	let { onstake }: { onstake: (validator: Validator) => void } = $props()

	type Key = 'power' | 'commission' | 'apr'
	const SORTS: { value: Key; label: string }[] = [
		{ value: 'power', label: 'Voting power' },
		{ value: 'commission', label: 'Commission' },
		{ value: 'apr', label: 'APR' },
	]
	const FIRST = 25

	let query = $state('')
	let sort = $state<Key>('power')
	let all = $state(false)

	// Voting-power order (the API's): the rank, and the order of ties.
	const rank = $derived(new Map(stake.validators.map((v, i) => [v.operatorAddress, i])))
	const largest = $derived(Math.max(0, ...stake.validators.map((v) => v.votingPowerShare)))

	const rows = $derived.by(() => {
		const q = query.trim().toLowerCase()
		const list = stake.validators.filter((v) => !q || v.moniker.toLowerCase().includes(q) || v.operatorAddress === q)
		// Commission: lowest first; voting power and APR: highest first.
		const value = (v: Validator) => (sort === 'power' ? -v.votingPowerShare : sort === 'commission' ? v.commission : -(v.apr ?? 0))
		return list.sort((a, b) => value(a) - value(b) || rank.get(a.operatorAddress)! - rank.get(b.operatorAddress)!)
	})
	const shown = $derived(all || query ? rows : rows.slice(0, FIRST))

	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
	// A validator keeping all of its rewards pays its delegators nothing.
	const greedy = (v: Validator) => v.commission >= 1
	/** A website worth linking: http(s) only, so a validator can't put a script behind the icon. */
	const site = (v: Validator) => (/^https?:\/\/[^\s]+$/i.test(v.website.trim()) ? v.website.trim() : undefined)
</script>

<Section title="Validators" count={stake.validators.length || undefined} info="Spreading stake over smaller validators keeps the network safer: no few of them hold enough to control it." stack>
	{#snippet actions()}
		<SearchField bind:value={query} placeholder="Search validators" size="sm" class="min-w-0 flex-1 sm:w-52 sm:flex-none" />
		<Select items={SORTS} value={sort} onValueChange={(next) => SORTS.some((s) => s.value === next) && (sort = next as Key)}>
			<SelectTrigger
				aria-label="Sort by"
				class="hover:bg-foreground/[0.05] focus-visible:ring-ring flex h-7 w-auto min-w-0 shrink-0 items-center gap-1 rounded-md border bg-transparent px-2 text-xs font-normal outline-none focus-visible:ring-2"
			>
				<span class="text-muted-foreground">Sort by</span>
				<SelectValue />
				<ChevronDownIcon class="text-muted-foreground size-3.5" aria-hidden="true" />
			</SelectTrigger>
			<SelectContent sideOffset={4} align="end" class="overlay min-w-40 overflow-hidden p-0">
				<SelectList class="p-1">
					{#each SORTS as item (item.value)}
						<SelectItem value={item.value} label={item.label} class="data-highlighted:bg-muted flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none">
							<span class="flex-1">{item.label}</span>
							<SelectItemIndicator class="w-3.5 shrink-0"><CheckIcon class="size-3.5" aria-hidden="true" /></SelectItemIndicator>
						</SelectItem>
					{/each}
				</SelectList>
			</SelectContent>
		</Select>
	{/snippet}

	{#if !stake.validators.length && stake.marketError}
		<LoadError what="the validators" error={stake.marketError} onretry={() => void loadMarket(true)} />
	{:else}
		<table class="w-full table-fixed text-left">
			<thead class="text-muted-foreground text-xs">
				<tr class="h-8 border-b">
					<th class="w-11 pl-3 font-normal max-sm:hidden">#</th>
					<th class="px-3 font-normal">Validator</th>
					<th class="w-54 px-3 text-right font-normal max-md:w-40 max-sm:hidden">Voting power</th>
					<th class="w-28 px-3 text-right font-normal max-sm:hidden">Commission</th>
					<th class="w-20 px-3 text-right font-normal">APR</th>
					<!-- On a phone the column takes no room, but its button stays for keyboards and screen readers. -->
					<th class="w-24 pr-3 font-normal max-sm:w-0 max-sm:p-0"><span class="sr-only">Stake</span></th>
				</tr>
			</thead>
			<tbody>
				{#if !stake.validators.length}
					{#each { length: 10 }, i (i)}
						<tr class="h-9 border-b last:border-b-0">
							<td class="pl-3 max-sm:hidden"><span class="skeleton block h-3 w-4"></span></td>
							<td class="px-3"><span class="skeleton block h-3.5 w-36"></span></td>
							<td class="px-3 max-sm:hidden"><span class="skeleton ml-auto block h-3.5 w-24"></span></td>
							<td class="px-3 max-sm:hidden"><span class="skeleton ml-auto block h-3.5 w-10"></span></td>
							<td class="px-3"><span class="skeleton ml-auto block h-3.5 w-12"></span></td>
							<td class="pr-3 max-sm:p-0"></td>
						</tr>
					{/each}
				{:else}
					{#each shown as v (v.operatorAddress)}
						{@const url = site(v)}
						<tr class="group hover:bg-foreground/[0.04] h-9 cursor-pointer border-b last:border-b-0" animate:flip={{ duration: ms(250) }} onclick={() => onstake(v)}>
							<td class="text-muted-foreground pl-3 text-xs tabular-nums max-sm:hidden">{rank.get(v.operatorAddress)! + 1}</td>
							<td class="px-3 py-1.5">
								<span class="flex min-w-0 items-center gap-1 leading-4">
									<span class="truncate" title={v.details || v.moniker}>{v.moniker}</span>
									{#if url}
										<a
											href={url}
											target="_blank"
											rel="noopener noreferrer nofollow"
											class="text-muted-foreground hover:text-foreground focus-visible:ring-ring shrink-0 rounded-sm opacity-0 outline-none group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2"
											aria-label="{v.moniker}’s website"
											onclick={(e) => e.stopPropagation()}
										>
											<ArrowRightUpIcon class="size-3.5" aria-hidden="true" />
										</a>
									{/if}
								</span>
								<span class={['block text-xs leading-4 tabular-nums sm:hidden', greedy(v) ? 'text-warning' : 'text-muted-foreground']}>{fmtCommission(v.commission)} commission</span>
							</td>
							<td class="px-3 max-sm:hidden">
								<!-- The bar is against the largest validator's share: against the whole, every one would be a sliver. -->
								<span class="flex items-center justify-end gap-2.5 tabular-nums">
									<span class="text-muted-foreground text-xs max-md:hidden">{compact.format(injNumber(BigInt(v.votingPower)))}</span>
									<Meter value={largest ? v.votingPowerShare / largest : 0} label="Voting power" tone="bg-foreground/45" size="sm" class="w-16 max-md:hidden" />
									<span class="w-12 text-right">{fmtPct(v.votingPowerShare)}</span>
								</span>
							</td>
							<td class={['px-3 text-right tabular-nums max-sm:hidden', greedy(v) && 'text-warning']}>{fmtCommission(v.commission)}</td>
							<td class="px-3 text-right tabular-nums">{fmtApr(v.apr)}</td>
							<td class="pr-3 text-right max-sm:p-0">
								<!-- The row's click already opens the dialog: stop this one so it doesn't open twice. -->
								<Button
									variant="row"
									size="xs"
									class="-mr-2 max-sm:sr-only"
									aria-label="Stake with {v.moniker}"
									onclick={(e) => {
										e.stopPropagation()
										onstake(v)
									}}
								>
									Stake
								</Button>
							</td>
						</tr>
					{:else}
						<tr>
							<td colspan="6"><EmptyState icon={SearchIcon} title="No validator matches" /></td>
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
		{#if !query && rows.length > FIRST}
			<More label={all ? 'Show less' : `Show all ${rows.length}`} aria-expanded={all} onclick={() => (all = !all)} />
		{/if}
	{/if}
</Section>
