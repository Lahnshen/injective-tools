<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Skeleton from '$lib/components/Skeleton.svelte'
	import { Button } from '$lib/components/ui/button'
	import { INJ_DENOM } from '$lib/injective/config'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import type { Hex } from '$lib/wallet/wallet.svelte'
	import { cw20OfAdapterDenom, erc20Of } from '../actions'

	// Whether a bank token also works as an ERC-20 on Injective EVM. Not a transaction: with a token pair (MultiVM Token
	// Standard) the bank balance *is* the ERC-20 balance, so there's nothing to convert; without one, who can create it.
	// INJ is the EVM's native coin; its ERC-20 form is wINJ.
	// Props: bind:open, denom (a bank denom), onwrap? (offers "Wrap INJ" for INJ when given).
	let { open = $bindable(false), denom, onwrap }: { open: boolean; denom: string; onwrap?: () => void } = $props()

	const token = $derived(tokenOf(denom))
	/** null: no ERC-20 form; undefined: loading. */
	let erc20 = $state<Hex | null>()
	let failed = $state(false)
	/** The ERC-20 is a bank denom's token pair (else the token is a plain ERC-20 itself). */
	let paired = $state(false)

	$effect(() => {
		if (!open || denom === INJ_DENOM) return
		erc20 = undefined
		failed = false
		let live = true
		erc20Of(denom).then(
			// An erc20: denom is an EVM token itself, paired or not.
			(address) => {
				if (!live) return
				paired = !!address
				erc20 = address ?? (denom.startsWith('erc20:') ? (denom.slice(6) as Hex) : null)
			},
			() => live && (failed = true),
		)
		return () => {
			live = false
		}
	})

	// Who may pair a denom with an ERC-20 (docs/research/injective-tokens.md §1): the adapter's denoms can only get one
	// through governance; other tokenfactory denoms through their admin or governance; Peggy and IBC denoms, anyone.
	const howToCreate = $derived(
		denom.startsWith('peggy0x') || denom.startsWith('ibc/') ? 'anyone can create one with MsgCreateTokenPair, without a proposal.'
		: denom.startsWith('factory/') && !cw20OfAdapterDenom(denom)
			? 'creating one needs its creator (the denom admin) or an Injective governance proposal (MsgCreateTokenPair).'
		: 'creating one needs an Injective governance proposal (MsgCreateTokenPair).',
	)
</script>

<Modal bind:open title="{token.symbol} as ERC-20">
	<div class="flex flex-col gap-3">
		{#if denom === INJ_DENOM}
			<p class="leading-5">
				INJ is Injective EVM’s native coin, like ETH on Ethereum: EVM wallets already show this balance. Apps that need an ERC-20
				use <span class="font-medium">wINJ</span> (1 wINJ = 1 INJ).
			</p>
			{#if onwrap}<Button variant="outline" size="sm" class="self-start" onclick={onwrap}>Wrap INJ</Button>{/if}
		{:else if failed}
			<p class="text-destructive text-xs">Couldn’t look up its ERC-20 form. Close this and try again.</p>
		{:else if erc20 === undefined}
			<Skeleton rows={2} height={16} />
		{:else if erc20}
			<p class="leading-5">
				{paired ? 'On Injective EVM this bank token and its ERC-20 share one balance: nothing to convert.' : 'This token is an ERC-20 on Injective EVM:'}
			</p>
			<Address address={erc20} head={10} tail={8} explorer />
		{:else}
			<p class="leading-5">No ERC-20 form yet: {howToCreate}</p>
		{/if}
	</div>
</Modal>
