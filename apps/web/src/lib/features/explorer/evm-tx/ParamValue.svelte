<script lang="ts">
	import { fmtRaw, toHuman } from '$lib/format'
	import { address } from '../describe/parts'
	import type { BsParam, BsToken } from '../evm'
	import Parts from '../parts/Parts.svelte'
	import TokenSymbol from '../TokenSymbol.svelte'

	// One decoded argument's value (a call's input, an event's parameter), as Blockscout decodes it: addresses linked,
	// numbers whole, bytes in mono, tuples and arrays as JSON. An amount argument of a fungible token gets a hint in its
	// units. Props: param, token? (the contract the argument belongs to, when it is a token).
	let { param, token }: { param: BsParam; token?: BsToken | null } = $props()

	// Amounts are in the token's units only when the token is fungible and the argument is named like an amount.
	const AMOUNT = /^_?(value|amount|wad|tokens|addedvalue|subtractedvalue|rawamount)$/i
	const MAX_UINT256 = ((1n << 256n) - 1n).toString()

	const isUint = (type: string) => /^u?int\d*$/.test(type)
	const isNumber = (v: unknown): v is string => typeof v === 'string' && /^-?\d+$/.test(v)
	const decimals = $derived(token?.type === 'ERC-20' && token.decimals !== null ? Number(token.decimals) : undefined)
	const hinted = $derived(decimals !== undefined && isUint(param.type) && AMOUNT.test(param.name) && isNumber(param.value) ? param.value : undefined)
	/** An amount in the token's units; the largest uint256 is the usual "unlimited" allowance. */
	const inToken = (raw: string, d: number) => (raw === MAX_UINT256 ? 'unlimited' : fmtRaw(raw, d))
</script>

{#if param.type === 'address' && typeof param.value === 'string'}
	<Parts parts={[address(param.value)]} />
{:else if param.type === 'address[]' && Array.isArray(param.value) && param.value.every((v) => typeof v === 'string')}
	<span class="flex flex-col">{#each param.value as v, i (i)}<Parts parts={[address(v)]} />{/each}</span>
{:else if isUint(param.type) && isNumber(param.value)}
	<span class="tabular-nums [overflow-wrap:anywhere]">{param.value}</span>
	{#if hinted && token && decimals !== undefined}
		<span class="text-muted-foreground tabular-nums" title="{toHuman(hinted, decimals)} {token.symbol ?? ''}">· {inToken(hinted, decimals)} <TokenSymbol {token} /></span>
	{/if}
{:else if typeof param.value === 'string' && !param.type.startsWith('bytes')}
	<span class="[overflow-wrap:anywhere]">{param.value}</span>
{:else if typeof param.value === 'string'}
	<span class="font-mono text-xs [overflow-wrap:anywhere]">{param.value}</span>
{:else}
	<pre class="max-h-40 overflow-auto font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify(param.value)}</pre>
{/if}
