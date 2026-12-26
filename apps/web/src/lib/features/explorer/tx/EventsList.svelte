<script lang="ts">
	import ChevronIcon from '$lib/icons/arrow-right-s-line.svelte'
	import { logIndex, type ExplorerLog } from '../api'

	// A transaction's events, grouped by message: one line each (its type, the first attributes that say something),
	// opened to all of its attributes. From 20 on, `filter` narrows them to those whose type or attributes hold its text.
	// Props: logs, filter? (text), several? (the transaction has several messages: a band names each group).
	let { logs, filter = '', several = false }: { logs: ExplorerLog[]; filter?: string; several?: boolean } = $props()

	type Attr = { key: string; value: string }
	/** Attributes every event repeats, which say nothing on a line. */
	const NOISE = new Set(['msg_index', 'authz_msg_index'])
	const SHOWN = 3

	// The explorer API can list a multi-message transaction's logs out of order; the chain ran them in order.
	const groups = $derived(
		logs
			.map((log) => ({ index: logIndex(log), events: (log.events ?? []).map((e, i) => ({ id: i, type: e.type, attrs: (e.attributes ?? []).filter((a) => !NOISE.has(a.key)) })) }))
			.sort((a, b) => a.index - b.index),
	)
	const wanted = $derived(filter.trim().toLowerCase())
	const shown = $derived(
		wanted
			? groups
					.map((g) => ({ ...g, events: g.events.filter((e) => e.type.toLowerCase().includes(wanted) || e.attrs.some((a) => a.key.toLowerCase().includes(wanted) || a.value.toLowerCase().includes(wanted))) }))
					.filter((g) => g.events.length)
			: groups,
	)
	/** 'injective.exchange.v1beta1.EventBatchSpotExecution' → 'EventBatchSpotExecution', its module in the title. */
	const shortType = (t: string) => t.split('.').at(-1) ?? t
	/** A line's attributes: short values only, cut. */
	const line = (attrs: Attr[]) =>
		attrs
			.filter((a) => a.value && a.value.length <= 120 && !a.value.startsWith('{') && !a.value.startsWith('['))
			.slice(0, SHOWN)
			.map((a) => ({ key: a.key, value: a.value.length > 44 ? `${a.value.slice(0, 20)}…${a.value.slice(-12)}` : a.value }))

	let open = $state<Record<string, boolean>>({})
</script>

{#each shown as group (group.index)}
	{#if several}
		<div class="bg-band text-muted-foreground flex h-8 items-center border-b px-3 text-xs">Message {group.index + 1}</div>
	{/if}
	{#each group.events as event (event.id)}
		{@const id = `${group.index}:${event.id}`}
		<div class="border-b last:border-0">
			<button
				type="button"
				class="hover:bg-foreground/[0.04] focus-visible:ring-ring flex h-9 w-full min-w-0 items-center gap-3 px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
				aria-expanded={!!open[id]}
				onclick={() => (open[id] = !open[id])}
			>
				<ChevronIcon class={['text-muted-foreground size-3.5 shrink-0 transition-transform duration-100', open[id] && 'rotate-90']} aria-hidden="true" />
				<span class="w-52 shrink-0 truncate font-medium max-sm:w-auto max-sm:flex-1" title={event.type}>{shortType(event.type)}</span>
				<span class="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px] max-sm:hidden">
					{#each line(event.attrs) as a, i (i)}<span class="mr-3"><span class="opacity-70">{a.key}</span> {a.value}</span>{/each}
				</span>
			</button>
			{#if open[id]}
				<dl class="appear grid grid-cols-1 gap-x-3 px-3 pb-2.5 pl-9 font-mono text-[11px] leading-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
					{#each event.attrs as a, j (j)}
						<dt class="text-muted-foreground truncate" title={a.key}>{a.key}</dt>
						<dd class="mb-1 min-w-0 [overflow-wrap:anywhere] sm:mb-0">{a.value}</dd>
					{/each}
				</dl>
			{/if}
		</div>
	{/each}
{/each}
