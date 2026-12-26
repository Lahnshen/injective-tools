<script lang="ts">
	import Change from '$lib/components/Change.svelte'
	import Figure from '$lib/components/Figure.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtUsd } from '$lib/format'
	import MemeAvatar from './MemeAvatar.svelte'
	import type { MemeLaunch } from './types'

	// One of the coins at the top of the list: its picture over the card's whole width, symbol and name, market cap with its
	// 24 h change, and a 3px line along the bottom edge while it's on its curve. On hover the picture grows a little inside
	// its frame. The whole card is a link to the coin.
	// Props: launch.
	let { launch }: { launch: MemeLaunch } = $props()
</script>

<a
	href="/memes/{launch.id}"
	class="surface group focus-visible:ring-ring hover:border-input relative flex min-w-0 flex-col overflow-hidden transition-colors duration-100 outline-none focus-visible:ring-2"
>
	<MemeAvatar image={launch.image} class="aspect-[4/3] w-full rounded-none" imgClass="group-hover:scale-[1.03]" eager />
	<span class="flex min-w-0 flex-col px-3 py-2">
		<span class="flex min-w-0 items-baseline gap-1.5 leading-5">
			<span class="shrink-0 text-[15px] font-medium"><bdi>{launch.symbol}</bdi></span>
			{#if launch.name !== launch.symbol}<span class="text-muted-foreground truncate"><bdi>{launch.name}</bdi></span>{/if}
		</span>
		<span class="mt-1 flex items-baseline gap-2 text-[17px] leading-6 tabular-nums">
			<span><Figure value={fmtUsd(launch.mcapUsd, { compact: true })} /></span>
			{#if launch.change24h !== undefined}<Change value={launch.change24h} tinted class="text-xs" />{/if}
		</span>
	</span>
	{#if launch.phase === 'curve'}
		<Meter value={Math.min(100, Math.max(0, launch.progressPct)) / 100} label="Curve progress" size="sm" class="absolute inset-x-0 bottom-0 rounded-none" />
	{/if}
</a>
