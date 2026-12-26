<script lang="ts" module>
	export type Action = 'mint' | 'burn' | 'edit' | 'handover' | 'giveup'
</script>

<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import RecipientField from '$lib/features/portfolio/components/RecipientField.svelte'
	import { parseRecipient } from '$lib/features/portfolio/address'
	import { toHuman } from '$lib/format'
	import { broadcast, type TxResult } from '$lib/injective/tx'
	import { knownBalance } from '$lib/stores/balances.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { untrack } from 'svelte'
	import type { MadeToken } from '../chain'
	import {
		MAX_AMOUNT,
		MAX_DESCRIPTION,
		NOBODY,
		amountToBase,
		burnPlan,
		descriptionProblem,
		editPlan,
		giveUpPlan,
		grouped,
		handOverPlan,
		logoProblem,
		mintPlan,
		nameProblem,
		symbolProblem,
		type Step,
	} from '../token'

	// One thing done to a token this account controls, in a dialog: the form, a sentence of what it changes, the button.
	// Mint and Burn change the supply (Burn only from your own balance); Edit details rewrites what wallets show (its
	// units and decimals stay); Hand over gives control to another address; Give up gives it to nobody, after the symbol
	// is typed, since it can't be undone.
	// Props: bind:open, action, token (MadeToken), ondone() (the token is read again).
	let { open = $bindable(false), action, token, ondone }: { open: boolean; action: Action; token: MadeToken; ondone: () => void } = $props()

	const symbol = $derived(token.symbol || token.subdenom)
	const TITLES: Record<Action, string> = { mint: 'Mint', burn: 'Burn', edit: 'Edit', handover: 'Hand over', giveup: 'Give up' }

	let amount = $state('')
	let details = $state({ name: '', symbol: '', logo: '', description: '' })
	let to = $state('')
	let typed = $state('')

	// A fresh form each time it opens.
	$effect(() => {
		if (!open) return
		amount = ''
		to = ''
		typed = ''
		details = untrack(() => ({ name: token.name, symbol: token.symbol, logo: token.logo, description: token.description }))
	})

	const held = $derived(knownBalance(token.denom))
	// The chain's whole supply can't pass its limit either.
	const room = $derived(MAX_AMOUNT - token.supply)
	const base = $derived(action === 'burn' ? amountToBase(amount, token.decimals, held) : amountToBase(amount, token.decimals, room))
	const recipient = $derived(parseRecipient(to.trim()))

	const fmt = (raw: bigint) => `${grouped(toHuman(raw, token.decimals))} ${symbol}`

	const editProblem = $derived(nameProblem(details.name) || symbolProblem(details.symbol) || logoProblem(details.logo) || descriptionProblem(details.description))
	const unchanged = $derived(details.name === token.name && details.symbol === token.symbol && details.logo === token.logo && details.description === token.description)

	/** What the dialog's button sends, or why it can't yet (a few words). */
	const plan = $derived.by((): Step[] | string => {
		const me = wallet.injectiveAddress
		if (!me) return 'Connect wallet'
		switch (action) {
			case 'mint':
				return typeof base === 'string' ? base : mintPlan(me, token.denom, base)
			case 'burn':
				return held === undefined ? 'Balance unknown' : typeof base === 'string' ? base : burnPlan(me, token.denom, base)
			case 'edit':
				return editProblem || (unchanged ? 'Nothing changed' : editPlan(me, token.denom, { ...details, decimals: token.decimals }))
			case 'handover':
				if (!to.trim()) return 'Enter an address'
				if (typeof recipient === 'string') return 'Check the address'
				if (recipient.inj === me) return 'That’s you'
				if (recipient.inj === NOBODY) return 'Use Give up control'
				return handOverPlan(me, token.denom, recipient.inj)
			case 'giveup':
				return typed.trim() === symbol ? giveUpPlan(me, token.denom) : `Type ${symbol}`
		}
	})

	/** What it changes, in a sentence. */
	const change = $derived.by(() => {
		if (action === 'mint') return typeof base === 'bigint' ? `Supply goes from ${fmt(token.supply)} to ${fmt(token.supply + base)}.` : `Supply now ${fmt(token.supply)}. What you mint goes to your wallet.`
		if (action === 'burn') return typeof base === 'bigint' && base <= token.supply ? `Supply goes from ${fmt(token.supply)} to ${fmt(token.supply - base)}.` : `Supply now ${fmt(token.supply)}. Burned tokens are gone for good.`
		if (action === 'edit') return 'Wallets and apps show the new details. Its denom and decimals stay as they are.'
		if (action === 'handover') return 'The new address can mint, burn and edit it. You no longer can.'
		return 'Nobody will ever mint, burn or edit it again. This can’t be undone.'
	})

	async function run(): Promise<TxResult> {
		if (typeof plan === 'string') throw new Error(plan)
		const { msgsOf } = await import('../create-msgs')
		return broadcast(msgsOf(plan))
	}

	function done() {
		open = false
		ondone()
	}

	const label = 'text-muted-foreground text-xs leading-4'
</script>

<Modal bind:open title="{TITLES[action]} {symbol}">
	<div class="flex flex-col gap-3">
		{#if action === 'mint' || action === 'burn'}
			<AmountInput
				label={action === 'mint' ? 'You mint' : 'You burn'}
				bind:amount
				denom={token.denom}
				decimals={token.decimals}
				balance={held}
				presets={action === 'burn' ? ['Max'] : undefined}
				usd={typeof base === 'bigint' ? usdValue(token.denom, base) : undefined}
				tokenSelect={false}
			/>
		{:else if action === 'edit'}
			<div class="grid grid-cols-[1fr_8rem] gap-2">
				<label class="flex min-w-0 flex-col gap-1">
					<span class={label}>Name</span>
					<input class="field" bind:value={details.name} maxlength={80} autocomplete="off" data-autofocus />
				</label>
				<label class="flex min-w-0 flex-col gap-1">
					<span class={label}>Symbol</span>
					<input class="field uppercase" value={details.symbol} oninput={(e) => (details.symbol = e.currentTarget.value.toUpperCase())} maxlength={12} autocomplete="off" spellcheck="false" />
				</label>
			</div>
			<label class="flex flex-col gap-1">
				<span class={label}>Logo</span>
				<input class="field" type="url" bind:value={details.logo} placeholder="https://…/logo.png" autocomplete="off" spellcheck="false" />
			</label>
			<label class="flex flex-col gap-1">
				<span class="flex justify-between {label}"><span>Description</span><span class="tabular-nums">{details.description.trim().length}/{MAX_DESCRIPTION}</span></span>
				<textarea class="field h-auto min-h-16 resize-y py-1.5 leading-5" rows="3" bind:value={details.description}></textarea>
			</label>
		{:else if action === 'handover'}
			<RecipientField bind:text={to} refused={typeof recipient !== 'string' && recipient.inj === wallet.injectiveAddress ? 'That’s your own address' : undefined} />
		{:else}
			<label class="flex flex-col gap-1">
				<span class={label}>Type {symbol} to confirm</span>
				<input class="field font-mono" bind:value={typed} placeholder={symbol} autocomplete="off" spellcheck="false" data-autofocus />
			</label>
		{/if}

		{#if action === 'giveup'}
			<Notice tone="warning">{change}</Notice>
		{:else}
			<!-- Under a tile it starts where the tile's text does. -->
			<p class={['text-muted-foreground text-xs leading-4', action !== 'edit' && 'px-3']}>{change}</p>
		{/if}

		<TxButton
			label={action === 'giveup' ? 'Give up control' : action === 'handover' ? 'Hand over control' : action === 'edit' ? 'Save details' : `${TITLES[action]} ${symbol}`}
			{run}
			variant={action === 'giveup' ? 'destructive' : 'default'}
			disabled={typeof plan === 'string'}
			disabledReason={typeof plan === 'string' ? plan : undefined}
			onSuccess={done}
			class="w-full"
		/>
	</div>
</Modal>
