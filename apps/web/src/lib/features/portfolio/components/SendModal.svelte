<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { addressKind } from '$lib/features/nfts/transfer'
	import { toBase } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { broadcast, canSendEvm, sendEvmTx } from '$lib/injective/tx'
	import { balanceOf, balances } from '$lib/stores/balances.svelte'
	import { tokenOf, usdValue } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { cw20OfToken } from '../actions'
	import { parseRecipient } from '../address'
	import { erc20TransferTx } from '../erc20'
	import RecipientField from './RecipientField.svelte'

	// Send a wallet token to an inj1… or 0x… address (a 0x address is the same account's inj1… form), or to a contract
	// (a 32-byte inj1…, like a DAO or multisig). Bank denoms go as MsgSend (with an optional memo, e.g. for an exchange
	// deposit), CW20 tokens as a CW20 transfer, plain ERC-20s (no bank denom) as an EVM transfer, which needs an EVM
	// wallet and an account address. Max keeps the app's gas reserve (GAS_RESERVE) when sending INJ.
	// Props: bind:open, denom, onsent.
	let { open = $bindable(false), denom, onsent }: { open: boolean; denom: string; onsent: () => void } = $props()

	let recipientText = $state('')
	let amount = $state('')
	let memo = $state('')
	$effect(() => {
		if (open) recipientText = amount = memo = ''
	})

	const token = $derived(tokenOf(denom))
	const cw20 = $derived(!!cw20OfToken(denom))
	const evm = $derived(balances.evm.some((b) => b.denom === denom))
	const memoAllowed = $derived(!cw20 && !evm)
	const balance = $derived(balanceOf(denom))
	const max = $derived(spendable(denom, balance))
	const base = $derived(toBase(amount, token.decimals))
	const recipient = $derived.by(() => {
		const parsed = parseRecipient(recipientText)
		return typeof parsed === 'string' ? undefined : parsed
	})
	const refused = $derived(evm && recipient && !recipient.evm ? 'An ERC-20 goes to an account' : undefined)
	const noGas = $derived(denom !== INJ_DENOM && balanceOf(INJ_DENOM) === 0n)

	// Contract code at the address, checked a moment after typing stops: a warning, not a stop (DAOs and multisigs are
	// contracts too).
	let kind = $state<'contract' | 'account' | 'unknown'>()
	$effect(() => {
		const r = recipient
		kind = undefined
		if (!r) return
		const timer = setTimeout(() => addressKind(r).then((k) => r === recipient && (kind = k)), 300)
		return () => clearTimeout(timer)
	})

	const problem = $derived(
		evm && !canSendEvm() ? 'Needs an EVM wallet'
		: !recipientText.trim() ? 'Enter a recipient'
		: !recipient || refused ? 'Check the recipient'
		: recipient.inj === wallet.injectiveAddress ? 'That’s your own address'
		: !base ? 'Enter an amount'
		: base > balance ? `Not enough ${token.symbol}`
		: undefined,
	)

	// The message builders (sdk-ts) load with the first press, not with the page.
	async function run() {
		const sender = wallet.injectiveAddress
		if (!sender || !recipient || !base) throw new Error('Enter a recipient and an amount first.')
		if (evm) {
			if (!recipient.evm) throw new Error('An ERC-20 goes to an account address.')
			return sendEvmTx(erc20TransferTx(denom, recipient.evm, base))
		}
		const { sendMsg } = await import('../actions-msgs')
		return broadcast(sendMsg(sender, recipient.inj, denom, base), { memo: memoAllowed ? memo.trim() || undefined : undefined })
	}
</script>

<Modal bind:open title="Send {token.symbol}">
	<div class="flex flex-col gap-3">
		<RecipientField bind:text={recipientText} {refused} />
		<AmountInput
			label="Amount"
			bind:amount
			{denom}
			decimals={token.decimals}
			tokenSelect={false}
			{balance}
			{max}
			note={denom === INJ_DENOM ? GAS_NOTE : undefined}
			usd={base ? usdValue(denom, base) : undefined}
		/>
		{#if memoAllowed}
			<label class="tile has-[input:focus]:inset-ring-ring block p-3 inset-ring inset-ring-transparent transition-shadow">
				<span class="text-muted-foreground block h-4 text-xs leading-4">Memo <span class="text-muted-foreground/70">optional</span></span>
				<input class="placeholder:text-muted-foreground/50 mt-1.5 block h-6 w-full min-w-0 bg-transparent outline-none" placeholder="Needed by some exchanges" maxlength="256" autocomplete="off" bind:value={memo} />
			</label>
		{/if}
		{#if kind === 'contract' && recipient && recipient.inj !== wallet.injectiveAddress}
			<Notice tone="warning">This address is a contract. Send only if it can hold {token.symbol}.</Notice>
		{/if}
		{#if noGas}
			<Notice tone="warning">No INJ for the network fee.</Notice>
		{/if}
		<TxButton
			label="Send {token.symbol}"
			{run}
			disabled={!!problem}
			disabledReason={problem}
			successTitle="Sent"
			onSuccess={() => {
				open = false
				onsent()
			}}
		/>
	</div>
</Modal>
