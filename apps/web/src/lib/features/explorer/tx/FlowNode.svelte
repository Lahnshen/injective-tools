<script lang="ts">
	import BankIcon from '$lib/icons/bank-line.svelte'
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import ContractIcon from '$lib/icons/contract-line.svelte'
	import FireIcon from '$lib/icons/fire-line.svelte'
	import PoolIcon from '$lib/icons/water-flash-line.svelte'
	import StackIcon from '$lib/icons/stack-line.svelte'
	import UserIcon from '$lib/icons/user-line.svelte'
	import { short } from '$lib/format'
	import { addressName, knownName } from '../describe/lookups'
	import { BURN, MINT } from '../flow'
	import { addressPath, parseAddress } from '../links'

	// One node of a transaction's flow: a small box with what the address is (an icon: an account, a contract, a pool, a
	// module, a validator) and its name or short address, a link to its page. Minted and burned tokens have nodes of
	// their own. Props: id (an address, MINT or BURN), signer? (marked above the box), dim? (another node is hovered).
	let { id, signer = false, dim = false }: { id: string; signer?: boolean; dim?: boolean } = $props()

	let looked = $state<string>()
	$effect(() => {
		const a = id
		let live = true
		looked = undefined
		if (a === MINT || a === BURN || knownName(a)) return
		addressName(a).then((n) => live && (looked = n), () => {})
		return () => (live = false)
	})
	const name = $derived(id === MINT ? 'Minted' : id === BURN ? 'Burned' : (knownName(id) ?? looked))
	const Icon = $derived.by(() => {
		if (id === MINT) return CoinsIcon
		if (id === BURN) return FireIcon
		if (id.startsWith('injvaloper')) return StackIcon
		if (!name) return UserIcon
		if (/pool/i.test(name)) return PoolIcon
		if (/module|escrow|collector|auction|bridge|factory/i.test(name)) return BankIcon
		return ContractIcon
	})
	const href = $derived(parseAddress(id) ? addressPath(id) : undefined)
	const label = $derived(name ?? (id.startsWith('0x') ? short(id) : short(id, 9, 5)))
</script>

<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	title={name ? `${name}\n${id}` : id}
	class={[
		'bg-card hover:border-foreground/40 focus-visible:ring-ring relative flex h-[26px] w-full items-center gap-1.5 rounded-sm border px-2 text-xs transition-[opacity,border-color] duration-100 outline-none focus-visible:ring-2',
		signer && 'border-foreground/40',
		dim && 'opacity-40',
	]}
>
	{#if signer}<span class="text-muted-foreground absolute -top-4 left-0 text-[11px] leading-4">Signer</span>{/if}
	<Icon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
	<span class={['truncate', !name && 'font-mono text-[11px]']}>{label}</span>
</svelte:element>
