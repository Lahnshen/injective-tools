<script lang="ts">
	import LoadError from '$lib/components/LoadError.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { adapterDenom, cw20OfAdapterDenom, cw20OfToken } from '$lib/features/portfolio/actions'
	import { resource } from '$lib/resource.svelte'
	import { resolveTokens, tokenOf } from '$lib/tokens/tokens.svelte'
	import type { Row } from '../forms'
	import { erc20Twin, ibcTrace } from '../denoms'
	import Rows from './Rows.svelte'

	// A denom: the token it is, its decimals, its other forms (the CW20 behind an adapter coin and the other way round, the
	// ERC-20 that shares its balance, the Ethereum contract of a Peggy coin) and, for an IBC coin, where it came from.
	let { denom }: { denom: string } = $props()

	$effect(() => void resolveTokens([denom]))
	const token = $derived(tokenOf(denom))

	const twin = resource(
		() => `converter:erc20:${denom}`,
		() => erc20Twin(denom),
	)
	const trace = resource(
		() => (denom.startsWith('ibc/') ? `converter:ibc:${denom}` : undefined),
		(signal) => ibcTrace(denom, signal),
	)

	// What the node didn't answer, in one line.
	const failed = $derived([...(trace.error && !trace.value ? ['where it came from'] : []), ...(twin.error && twin.value === undefined ? ['its ERC-20'] : [])])
	function retry() {
		if (trace.error) void trace.refresh()
		if (twin.error) void twin.refresh()
	}

	const rows = $derived.by((): Row[] => {
		const list: Row[] = [
			{ label: 'Denom', value: denom },
			{ label: 'Decimals', value: String(token.decimals), info: token.sources.length ? undefined : 'Not listed anywhere: its amounts are shown in base units' },
		]
		const adapterCw20 = cw20OfAdapterDenom(denom)
		const cw20 = cw20OfToken(denom)
		if (adapterCw20) list.push({ label: 'CW20', value: adapterCw20, info: 'The CW20 the adapter holds for this coin, one for one' })
		if (cw20) list.push({ label: 'Bank coin', value: adapterDenom(cw20), info: 'What the CW20 becomes through Injective’s CW20 adapter' })
		if (denom.startsWith('peggy')) list.push({ label: 'Ethereum contract', value: denom.slice(5), info: 'Bridged from Ethereum through Peggy' })
		if (denom.startsWith('erc20:')) list.push({ label: 'ERC-20', value: denom.slice(6) })
		if (twin.value) list.push({ label: 'ERC-20', value: twin.value, info: 'Shares this coin’s balance on Injective EVM. Asked of an Injective node' })
		if (trace.value) list.push({ label: 'IBC path', value: trace.value.path || 'direct', info: 'Asked of an Injective node' }, { label: 'Original denom', value: trace.value.base })
		return list
	})
</script>

<div class="flex items-center gap-2.5 border-b px-3 py-2.5">
	<TokenIcon {token} size="lg" />
	<div class="min-w-0">
		<p class="truncate font-medium">{token.symbol}</p>
		<p class="text-muted-foreground truncate text-xs leading-4">{token.name === denom ? 'Not listed' : token.name}</p>
	</div>
</div>
<Rows {rows} />
{#if failed.length}
	<LoadError what={failed.join(' and ')} error={trace.error || twin.error} busy={trace.loading || twin.loading} onretry={retry} class="border-t" />
{/if}
