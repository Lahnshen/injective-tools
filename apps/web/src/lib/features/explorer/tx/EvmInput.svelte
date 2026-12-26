<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import CodeBlock from '../CodeBlock.svelte'
	import type { BsToken, BsTx, EvmTx } from '../evm'
	import ParamValue from '../evm-tx/ParamValue.svelte'

	// An EVM transaction's input: the method's signature and its arguments decoded, the raw hex on request. Without a
	// decoding: the 4-byte selector and the hex (a creation's: the bytecode); while one may still come, the selector's
	// line has a placeholder where the name will be. Bytes that are calls themselves (a multicall's) stay hex.
	// Props: tx, decoded (undefined while it is looked up, null when nobody decodes it), token? (the called contract as
	// a token: an amount argument gets a hint in its units).
	interface Props {
		tx: EvmTx
		decoded: BsTx['decoded_input'] | undefined
		token?: BsToken | null
	}
	let { tx, decoded, token }: Props = $props()

	let raw = $state(false)
	const selector = $derived(tx.to && tx.input.length >= 10 ? tx.input.slice(0, 10) : undefined)
</script>

{#if decoded && !raw}
	<div class="flex min-h-9 items-center gap-2 border-b px-3 py-2">
		<p class="min-w-0 flex-1 font-mono text-xs leading-5 [overflow-wrap:anywhere]">{decoded.method_call}</p>
		<Button variant="ghost" size="xs" class="-mr-2 shrink-0" onclick={() => (raw = true)}>Raw</Button>
	</div>
	{#each decoded.parameters as p, i (i)}
		<div class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 border-b px-3 py-2 leading-4 last:border-0 sm:grid-cols-[11rem_minmax(0,1fr)]">
			<span class="min-w-0">
				<span class="block truncate" title={p.name}>{p.name || `#${i}`}</span>
				<span class="text-muted-foreground block truncate font-mono text-[11px]" title={p.type}>{p.type}</span>
			</span>
			<span class="min-w-0"><ParamValue param={p} {token} /></span>
		</div>
	{/each}
{:else if tx.input === '0x'}
	<p class="text-muted-foreground px-3 py-2.5 text-xs">No input: a plain transfer.</p>
{:else}
	<div class="flex flex-col gap-2 px-3 py-3">
		{#if decoded}
			<Button variant="ghost" size="xs" class="-mt-1 -mr-2 self-end" onclick={() => (raw = false)}>Decoded</Button>
		{:else if selector}
			<p class="flex items-center gap-1 text-xs leading-4" aria-busy={decoded === undefined}>
				<span class="text-muted-foreground">Method ID</span> <span class="font-mono">{selector}</span>
				{#if decoded === undefined}<span class="skeleton ml-2 h-3 w-36"></span>{/if}
			</p>
		{/if}
		<CodeBlock text={tx.input} label="input data" class="max-h-60 break-all" />
	</div>
{/if}
