<script lang="ts">
	import ChevronIcon from '$lib/icons/arrow-right-s-line.svelte'
	import { fmtRaw, toHuman } from '$lib/format'
	import { INJ_DECIMALS } from '$lib/injective/config'
	import EvmAddressLink from '../EvmAddressLink.svelte'
	import type { StateDiff } from '../evm'

	// What an EVM transaction changed, account by account (the node's prestate tracer): its INJ balance before and after,
	// the change in colour, its nonce, and how many storage slots changed, opened to the slots. Props: diff.
	let { diff }: { diff: StateDiff } = $props()

	const accounts = $derived(
		[...new Set([...Object.keys(diff.pre), ...Object.keys(diff.post)])].map((address) => {
			const pre = diff.pre[address] ?? {}
			const post = diff.post[address] ?? {}
			const before = pre.balance !== undefined ? BigInt(pre.balance) : undefined
			const after = post.balance !== undefined ? BigInt(post.balance) : before
			const slots = [...new Set([...Object.keys(pre.storage ?? {}), ...Object.keys(post.storage ?? {})])].map((slot) => ({ slot, from: pre.storage?.[slot], to: post.storage?.[slot] }))
			return { address, before, after, nonce: post.nonce !== undefined && post.nonce !== pre.nonce ? [pre.nonce, post.nonce] : undefined, slots }
		}),
	)
	let open = $state<Record<string, boolean>>({})
	const inj = (v: bigint) => `${fmtRaw(v, INJ_DECIMALS)} INJ`
</script>

<table class="w-full table-fixed">
	<thead class="text-muted-foreground text-xs">
		<tr class="border-b">
			<th class="h-8 px-3 text-left font-normal">Address</th>
			<th class="h-8 w-40 px-3 text-right font-normal max-md:hidden">Before</th>
			<th class="h-8 w-40 px-3 text-right font-normal max-md:hidden">After</th>
			<th class="h-8 w-36 px-3 text-right font-normal">Change</th>
			<th class="h-8 w-28 px-3 text-right font-normal max-sm:hidden">Storage</th>
		</tr>
	</thead>
	<tbody>
		{#each accounts as a (a.address)}
			{@const change = a.before !== undefined && a.after !== undefined ? a.after - a.before : 0n}
			<tr class="h-9 border-b last:border-0">
				<td class="px-3"><EvmAddressLink address={a.address} />{#if a.nonce}<span class="text-muted-foreground block text-[11px] leading-3">Nonce {a.nonce[0]} → {a.nonce[1]}</span>{/if}</td>
				<td class="px-3 text-right tabular-nums max-md:hidden" title={a.before !== undefined ? `${toHuman(a.before, INJ_DECIMALS)} INJ` : undefined}>{a.before !== undefined ? inj(a.before) : '–'}</td>
				<td class="px-3 text-right tabular-nums max-md:hidden" title={a.after !== undefined ? `${toHuman(a.after, INJ_DECIMALS)} INJ` : undefined}>{a.after !== undefined ? inj(a.after) : '–'}</td>
				<td class={['px-3 text-right tabular-nums', change > 0n && 'text-long', change < 0n && 'text-short']} title="{toHuman(change < 0n ? -change : change, INJ_DECIMALS)} INJ">
					{change === 0n ? '' : `${change < 0n ? '−' : '+'}${inj(change < 0n ? -change : change)}`}
				</td>
				<td class="px-3 text-right max-sm:hidden">
					{#if a.slots.length}
						<button type="button" class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs" aria-expanded={!!open[a.address]} onclick={() => (open[a.address] = !open[a.address])}>
							{a.slots.length} slot{a.slots.length === 1 ? '' : 's'}<ChevronIcon class={['size-3.5 transition-transform duration-100', open[a.address] && 'rotate-90']} aria-hidden="true" />
						</button>
					{/if}
				</td>
			</tr>
			{#if open[a.address]}
				<tr class="border-b">
					<td colspan="5" class="px-3 py-2">
						<dl class="grid grid-cols-1 gap-x-3 gap-y-1 font-mono text-[11px] leading-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
							{#each a.slots as s (s.slot)}
								<dt class="text-muted-foreground truncate" title={s.slot}>{s.slot}</dt>
								<dd class="min-w-0 [overflow-wrap:anywhere]"><span class="text-muted-foreground">{s.from ?? '0x0'}</span> → {s.to ?? '0x0'}</dd>
							{/each}
						</dl>
					</td>
				</tr>
			{/if}
		{/each}
	</tbody>
</table>
