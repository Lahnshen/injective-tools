<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import Spark from '$lib/components/charts/Spark.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtUsd } from '$lib/format'
	import { ms } from '$lib/motion'
	import MemeAvatar from './MemeAvatar.svelte'
	import Progress from './Progress.svelte'
	import { fmtMcap, perpLabel } from './text'
	import { LAUNCHPAD_NAME, WARNING_LABEL, type MemeLaunch } from './types'

	// The list as a table, a row per coin and each row a link: coin, launchpad, age, market cap, 24 h change with its
	// sparkline and 24 h volume (each only while some coin in the list has one), curve progress. On a phone: coin, market cap and
	// change. New rows light up; a market cap that moved flashes; rows glide to their new place.
	// Props: items, now (ms), fresh (ids new since the last read), moves (id → which way its market cap moved), class?.
	let { items, now, fresh, moves, class: className = '' }: { items: MemeLaunch[]; now: number; fresh: Set<string>; moves: Map<string, 'up' | 'down'>; class?: string } = $props()

	const withVolume = $derived(items.some((l) => (l.volume24hUsd ?? 0) > 0))
	const withChange = $derived(items.some((l) => l.change24h !== undefined || (l.spark?.length ?? 0) > 1))
	// Written out whole, so Tailwind sees each class: coin, launchpad, age, market cap, [24h], [volume], progress.
	const COLS = {
		'11': 'grid-cols-[minmax(0,1fr)_auto_5rem] sm:grid-cols-[minmax(0,1fr)_6rem_2.5rem_5.5rem_8.5rem_5.5rem_7.5rem] xl:grid-cols-[minmax(0,1fr)_8rem_3.5rem_6.5rem_9rem_6.5rem_8.5rem]',
		'10': 'grid-cols-[minmax(0,1fr)_auto_5rem] sm:grid-cols-[minmax(0,1fr)_6rem_2.5rem_5.5rem_8.5rem_7.5rem] xl:grid-cols-[minmax(0,1fr)_8rem_3.5rem_6.5rem_9rem_8.5rem]',
		'01': 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_6rem_2.5rem_5.5rem_5.5rem_7.5rem] xl:grid-cols-[minmax(0,1fr)_8rem_3.5rem_6.5rem_6.5rem_8.5rem]',
		'00': 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_6rem_2.5rem_5.5rem_7.5rem] xl:grid-cols-[minmax(0,1fr)_8rem_3.5rem_6.5rem_8.5rem]',
	}
	const cols = $derived(COLS[`${withChange ? 1 : 0}${withVolume ? 1 : 0}` as keyof typeof COLS])
	const row = 'grid items-center gap-x-4 px-3 leading-4'
</script>

<div class={['surface overflow-hidden', className]}>
	<div class={[row, cols, 'text-muted-foreground bg-band h-8 border-b text-xs']} aria-hidden="true">
		<span>Coin</span>
		<span class="max-sm:hidden">Launchpad</span>
		<span class="text-right max-sm:hidden">Age</span>
		<span class="text-right">Market cap</span>
		{#if withChange}<span class="text-right">24h</span>{/if}
		{#if withVolume}<span class="text-right max-sm:hidden">24h volume</span>{/if}
		<span class="text-right max-sm:hidden">Progress</span>
	</div>
	<ul>
		{#each items as launch (launch.id)}
			{@const flash = moves.get(launch.id)}
			<li class={['border-b last:border-0', fresh.has(launch.id) && 'arrive']} animate:flip={{ duration: ms(250) }} in:fade={{ duration: fresh.has(launch.id) ? ms(200) : 0 }}>
				<a href="/memes/{launch.id}" class={[row, cols, 'hover:bg-foreground/[0.04] focus-visible:ring-ring h-11 outline-none focus-visible:ring-2 focus-visible:ring-inset']}>
					<span class="flex min-w-0 items-center gap-2.5">
						<MemeAvatar image={launch.image} />
						<span class="min-w-0">
							<span class="flex min-w-0 items-center gap-1.5">
								<span class="truncate font-medium"><bdi>{launch.symbol}</bdi></span>
								{#if launch.warning}<Badge tone="destructive" title={launch.warning.text}>{WARNING_LABEL[launch.warning.kind]}</Badge>{/if}
							</span>
							<span class="text-muted-foreground block truncate text-xs"><bdi>{launch.name}</bdi></span>
						</span>
					</span>
					<span class="min-w-0 max-sm:hidden">
						<span class="block truncate">{LAUNCHPAD_NAME[launch.launchpad]}</span>
						{#if launch.perp}<span class="text-muted-foreground block truncate text-xs" title="Treasury thesis: {launch.perp.ticker}">{perpLabel(launch.perp)}</span>{/if}
					</span>
					<span class="text-muted-foreground text-right tabular-nums max-sm:hidden" title={launch.createdAt ? fmtExactTime(launch.createdAt) : undefined}>{launch.createdAt ? fmtAge(launch.createdAt, now) : '–'}</span>
					<span class="text-right tabular-nums">
						{#key launch.mcapUsd}<span class={flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : ''}>{fmtMcap(launch.mcapUsd)}</span>{/key}
					</span>
					{#if withChange}
						<span class="flex items-center justify-end gap-2">
							{#if launch.spark && launch.spark.length > 1}<Spark values={launch.spark} width={48} height={20} class="max-sm:hidden" />{/if}
							<Change value={launch.change24h} class="text-xs" />
						</span>
					{/if}
					{#if withVolume}<span class={['text-right tabular-nums max-sm:hidden', !launch.volume24hUsd && 'text-muted-foreground']}>{fmtUsd(launch.volume24hUsd, { compact: true })}</span>{/if}
					<span class="text-right text-xs max-sm:hidden"><Progress {launch} /></span>
				</a>
			</li>
		{/each}
	</ul>
</div>
