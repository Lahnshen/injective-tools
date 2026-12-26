<script lang="ts">
	import { short } from '$lib/format'
	import { addressName, knownName } from '../describe/lookups'
	import { LINK, addressPath, parseAddress } from '../links'

	// An address in a sentence: its name when it has one (a module account, a known contract, a contract's label, a
	// validator's moniker), else the shortened address; linked to its explorer page, the full address in its title.
	// Props: address.
	let { address }: { address: string } = $props()

	const valid = $derived(!!parseAddress(address))
	let looked = $state<string>()
	$effect(() => {
		const a = address
		let live = true
		looked = undefined
		if (knownName(a) || !parseAddress(a)) return
		addressName(a).then(
			(name) => live && (looked = name),
			() => {},
		)
		return () => (live = false)
	})

	const name = $derived(knownName(address) ?? looked)
	/** inj1abcd…uvwxyz like the app's Address component (the prefix kept whole: injvaloper1…); 0x1234…abcd. */
	const shortened = $derived.by(() => {
		const sep = address.lastIndexOf('1')
		return address.startsWith('0x') || sep < 1 ? short(address) : short(address, Math.min(sep, 12) + 5, 6)
	})
</script>

{#snippet label()}
	{#if name}{name}{:else}<span class="font-mono text-[0.92em]">{shortened}</span>{/if}
{/snippet}

{#if valid}
	<a href={addressPath(address)} class={LINK} title={name ? `${name}\n${address}` : address}>{@render label()}</a>
{:else}
	<span title={address}>{@render label()}</span>
{/if}
