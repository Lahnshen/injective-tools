<script lang="ts">
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import { Button } from '$lib/components/ui/button'
	import { fmtDayTime, fmtExactTime } from '$lib/dates'
	import { resource } from '$lib/resource.svelte'
	import { chainPace } from '../blocks'
	import { blockTime } from '../dates'
	import { dateRows } from '../forms'
	import Rows from './Rows.svelte'

	// A number read as a block height: about when it was made (or will be), from the latest block and the average pace.
	let { height }: { height: number } = $props()

	const pace = resource(() => 'converter:pace', chainPace, { every: 60_000 })
	const at = $derived(pace.value && Math.round(blockTime(height, pace.value, pace.value.msPerBlock)))
	const made = $derived(!!pace.value && height <= pace.value.height)
	// The rows of that time, all of them "about": seconds would claim more than an average can know.
	const rows = $derived(at === undefined ? [] : dateRows(at, Date.now()).filter((r) => r.label !== 'Unix milliseconds'))
</script>

{#if at !== undefined && pace.value}
	<div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-3 py-2">
		<p class="flex flex-wrap items-center gap-x-1.5" title={fmtExactTime(at)}>
			Block {height.toLocaleString('en-US')}: about {fmtDayTime(at)}
			<InfoTip text="Worked out from the latest block and the average time between blocks over the last day, read from Injective’s explorer." />
			<span class="text-muted-foreground text-xs">{made ? '' : `${(height - pace.value.height).toLocaleString('en-US')} blocks from now`}</span>
		</p>
		{#if made}<Button href="/explorer/block/{height}" variant="outline" size="sm">Open in explorer</Button>{/if}
	</div>
	<Rows {rows} />
{:else if pace.error}
	<LoadError what="the latest block" error={pace.error} busy={pace.loading} onretry={pace.refresh} />
{:else}
	<div class="px-3 py-3"><span class="skeleton block h-5 w-64 rounded-md"></span></div>
{/if}
