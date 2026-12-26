<script lang="ts">
	import Amount from './Amount.svelte'
	import CodeBlock from './CodeBlock.svelte'
	import CopyText from './CopyText.svelte'
	import Fields from './Fields.svelte'
	import { decoded, fieldLabel, isCoin, isCoinList, isEmpty, isScalar, type Scalar } from './fields'
	import { addressPath, parseAddress } from './links'

	// A message's decoded value as a key/value list: addresses link to their explorer page, coins read as token amounts,
	// nested objects indent (two levels; deeper ones, and JSON sent as a string like a contract's execute msg, show as
	// JSON). A list of objects stacks them, numbered. Empty values are left out.
	// Props: value (an object, or a list of them), depth? (0 at the top).
	let { value, depth = 0 }: { value: Record<string, unknown> | unknown[]; depth?: number } = $props()

	const MAX_DEPTH = 2
	// Label beside value from 18rem of the list's own width (a container query, not the screen's: a nested list is
	// narrow), label above value below that, so a value is never squeezed to nothing. Stacked, a label hugs its value.
	const GRID = 'grid grid-cols-1 gap-x-3 gap-y-1.5 text-xs leading-5 @min-[18rem]:grid-cols-[minmax(0,7rem)_minmax(0,1fr)] @min-[40rem]:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]'
	const LABEL = 'text-muted-foreground -mb-1.5 truncate @min-[18rem]:mb-0'

	const entries = $derived(Array.isArray(value) ? [] : Object.entries(value).filter(([, v]) => !isEmpty(v)))
	const json = (v: unknown) => JSON.stringify(v, null, 2)
	const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
</script>

{#snippet scalar(v: Scalar)}
	{#if typeof v === 'string' && parseAddress(v)}
		<CopyText text={v} href={addressPath(v)} />
	{:else}
		<span class={['[overflow-wrap:anywhere]', typeof v === 'string' && /^0x[0-9a-fA-F]+$/.test(v) && 'font-mono']}>{String(v)}</span>
	{/if}
{/snippet}

{#snippet code(v: unknown)}
	<CodeBlock text={json(v)} class="max-h-72" />
{/snippet}

{#if Array.isArray(value)}
	<div class="flex flex-col gap-2">
		{#each value as item, i (i)}
			<div class="min-w-0">
				{#if value.length > 1}<p class="text-muted-foreground mb-0.5 text-xs tabular-nums">#{i + 1}</p>{/if}
				{#if isObject(item)}<Fields value={item} {depth} />{:else}{@render code(item)}{/if}
			</div>
		{/each}
	</div>
{:else if !entries.length}
	<p class="text-muted-foreground text-xs">No fields</p>
{:else}
	<div class="@container">
		<dl class={GRID}>
			{#each entries as [key, raw] (key)}
				{@const v = decoded(raw)}
				<dt class={LABEL} title={key}>{fieldLabel(key)}</dt>
				<dd class="min-w-0">
					{#if isCoin(v)}
						<Amount coin={v} />
					{:else if isCoinList(v)}
						<span class="flex flex-wrap gap-x-3">{#each v as coin, i (i)}<Amount {coin} />{/each}</span>
					{:else if isScalar(v)}
						{@render scalar(v)}
					{:else if Array.isArray(v) && v.every(isScalar)}
						<span class="flex flex-col">{#each v as item, i (i)}<span>{@render scalar(item)}</span>{/each}</span>
					{:else if v !== raw || depth >= MAX_DEPTH}
						{@render code(v)}
					{:else}
						<div class="border-l pl-2.5"><Fields value={v as Record<string, unknown> | unknown[]} depth={depth + 1} /></div>
					{/if}
				</dd>
			{/each}
		</dl>
	</div>
{/if}
