<script lang="ts">
	import SeedlingIcon from '$lib/icons/seedling-line.svelte'
	import StockIcon from '$lib/icons/stock-line.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import MemeAvatar from './MemeAvatar.svelte'
	import { fmtMcap, perpLabel, progressLabel } from './text'
	import { LAUNCHPAD_NAME, WARNING_LABEL, type MemeLaunch } from './types'

	// A coin in the list's grid, one link 7rem high: its picture flush on the left (a warning on its corner), then symbol and
	// age, name, market cap with its 24 h change, and at the bottom its curve progress or that it graduated. The launchpad is
	// a tiny icon. A market cap that moved since the last read flashes in its direction.
	// Props: launch, now (ms, for the age), flash? ('up' | 'down': it moved in the last read).
	let { launch, now, flash }: { launch: MemeLaunch; now: number; flash?: 'up' | 'down' } = $props()

	const Pad = $derived(launch.launchpad === 'sprout' ? SeedlingIcon : StockIcon)
	const padTitle = $derived(launch.perp ? `${LAUNCHPAD_NAME[launch.launchpad]}: ${perpLabel(launch.perp)}` : LAUNCHPAD_NAME[launch.launchpad])
</script>

<a
	href="/memes/{launch.id}"
	class="surface group focus-visible:ring-ring hover:border-input flex h-28 min-w-0 overflow-hidden transition-colors duration-100 outline-none focus-visible:ring-2"
>
	<span class="relative shrink-0">
		<MemeAvatar image={launch.image} class="size-28 rounded-none" imgClass="group-hover:brightness-110" />
		{#if launch.warning}
			<span class="bg-card absolute top-1 left-1 rounded-sm"><Badge tone="destructive" title={launch.warning.text}>{WARNING_LABEL[launch.warning.kind]}</Badge></span>
		{/if}
	</span>
	<span class="flex min-w-0 flex-1 flex-col px-3 pt-2 pb-2.5 leading-5">
		<span class="flex min-w-0 items-center gap-1.5">
			<span class="truncate font-medium"><bdi>{launch.symbol}</bdi></span>
			<Pad class="text-muted-foreground size-3 shrink-0" aria-label={padTitle} role="img" />
			<span class="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums" title={launch.createdAt ? fmtExactTime(launch.createdAt) : undefined}>{launch.createdAt ? fmtAge(launch.createdAt, now) : ''}</span>
		</span>
		<span class="text-muted-foreground truncate text-xs leading-4"><bdi>{launch.name}</bdi></span>
		<span class="mt-0.5 flex items-baseline gap-2 tabular-nums">
			{#key launch.mcapUsd}<span class={flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : ''}>{fmtMcap(launch.mcapUsd)}</span>{/key}
			{#if launch.change24h !== undefined}<Change value={launch.change24h} class="text-xs" />{/if}
		</span>
		<span class="mt-auto flex items-center gap-2 text-xs leading-4">
			{#if launch.phase === 'curve'}
				<Meter value={Math.min(100, Math.max(0, launch.progressPct)) / 100} label="Curve progress" size="sm" class="flex-1" />
				<span class="text-muted-foreground w-11 shrink-0 text-right tabular-nums">{progressLabel(launch)}</span>
			{:else if launch.phase === 'graduated' || launch.phase === 'presale'}
				<Badge tone={launch.phase === 'graduated' ? 'success' : 'neutral'}>{progressLabel(launch)}</Badge>
			{/if}
		</span>
	</span>
</a>
