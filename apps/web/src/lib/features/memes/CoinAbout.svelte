<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { fmtPct } from '$lib/format'
	import MemeAvatar from './MemeAvatar.svelte'
	import { perpLabel } from './text'
	import { LAUNCHPAD_NAME, type MemeLaunchDetail } from './types'

	// What a coin is, for the About tab: its picture large beside its description, then who made it, when, the contract it
	// trades on, its token, and what the launchpad's warning says in full.
	// Props: launch.
	let { launch }: { launch: MemeLaunchDetail } = $props()
</script>

<div>
	<div class="flex flex-col gap-3 p-3">
		{#if launch.warning}<Notice tone="destructive">{launch.warning.text}</Notice>{/if}
		<div class="flex flex-col gap-3 sm:flex-row">
			<MemeAvatar image={launch.image} class="size-40 rounded-md max-sm:size-28" />
			<div class="flex min-w-0 flex-1 flex-col gap-2">
				<p class="text-[15px] leading-5 font-medium"><bdi>{launch.name}</bdi> <span class="text-muted-foreground font-normal"><bdi>{launch.symbol}</bdi></span></p>
				{#if launch.description}
					<p class="text-muted-foreground max-w-prose break-words whitespace-pre-line">{launch.description}</p>
				{/if}
			</div>
		</div>
	</div>
	<dl class="rows border-t px-3 py-2.5">
		<div>
			<dt>Creator</dt>
			<dd><Address address={launch.creator} explorer head={6} tail={4} /></dd>
		</div>
		{#if launch.createdAt}
			<div>
				<dt>Launched</dt>
				<dd title={fmtExactTime(launch.createdAt)}>{fmtDayTime(launch.createdAt)}</dd>
			</div>
		{/if}
		<div>
			<dt>Launchpad</dt>
			<dd>{LAUNCHPAD_NAME[launch.launchpad]}</dd>
		</div>
		<div>
			<dt>Contract</dt>
			<dd><Address address={launch.contract} explorer head={6} tail={4} /></dd>
		</div>
		<div>
			<dt>Token</dt>
			<dd><Address address={launch.token} explorer head={6} tail={4} /></dd>
		</div>
		<div>
			<dt>Trade fee</dt>
			<dd>{fmtPct(launch.tradeFeeBps / 10_000, launch.tradeFeeBps % 100 ? 2 : 0)}</dd>
		</div>
		{#if launch.perp}
			<div>
				<dt>Treasury</dt>
				<dd title={launch.perp.ticker}>{perpLabel(launch.perp)}</dd>
			</div>
		{/if}
	</dl>
</div>
