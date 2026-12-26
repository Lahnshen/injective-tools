<script lang="ts">
	import Address from '$lib/components/Address.svelte'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { fmtRaw, short, toBase } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { broadcast } from '$lib/injective/tx'
	import { balanceOf } from '$lib/stores/balances.svelte'
	import { tokenOf, usdValue } from '$lib/tokens/tokens.svelte'
	import type { Hex } from '$lib/wallet/wallet.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { REGISTER_FEE, adapterDenom, cw20OfAdapterDenom, cw20OfToken, erc20Of, isRegistered } from '../actions'

	// CW20 ⇄ bank, 1:1, through Injective's CW20 adapter. To bank: a CW20 send to the adapter, registering the CW20 first
	// (0.1 INJ, same tx) when the adapter doesn't know it yet; it also says whether the bank form has an ERC-20.
	// To CW20: the adapter's redeem_and_transfer back to this account.
	// Props: bind:open, direction ('toBank': denom is 'cw20:<addr>' | 'toCw20': denom is the adapter's factory denom), denom, ondone.
	interface Props {
		open: boolean
		direction: 'toBank' | 'toCw20'
		denom: string
		ondone: () => void
	}
	let { open = $bindable(false), direction, denom, ondone }: Props = $props()

	const toBank = $derived(direction === 'toBank')
	const cw20 = $derived((toBank ? cw20OfToken(denom) : cw20OfAdapterDenom(denom)) ?? '')
	const bankDenom = $derived(cw20 ? adapterDenom(cw20) : '')
	const target = $derived(toBank ? bankDenom : `cw20:${cw20}`)
	// Raw amounts are the same on both sides: the decimals come from whichever side the registry knows.
	const token = $derived([tokenOf(denom), tokenOf(target)].find((t) => t.sources.length) ?? tokenOf(denom))

	let amount = $state('')
	let registered = $state<boolean>()
	let checkFailed = $state(false)
	let attempt = $state(0)
	/** The bank form's ERC-20 address; null: it has none; undefined: unknown (loading or failed). */
	let erc20 = $state<Hex | null>()

	$effect(() => {
		if (open) amount = ''
	})
	$effect(() => {
		void attempt // Retry asks the adapter again
		if (!open) return
		registered = erc20 = undefined
		checkFailed = false
		if (!toBank || !cw20) return
		let live = true
		isRegistered(cw20).then(
			(yes) => live && (registered = yes),
			() => live && (checkFailed = true),
		)
		erc20Of(bankDenom).then(
			(address) => live && (erc20 = address),
			() => {},
		)
		return () => {
			live = false
		}
	})

	const balance = $derived(balanceOf(denom))
	const base = $derived(toBase(amount, token.decimals))
	const register = $derived(toBank && registered === false)
	const problem = $derived(
		!cw20 ? 'Not a CW20 token'
		: toBank && checkFailed ? 'Adapter not checked'
		: toBank && registered === undefined ? 'Checking the adapter…'
		: !base ? 'Enter an amount'
		: base > balance ? `Not enough ${token.symbol}`
		: register && balanceOf(INJ_DENOM) <= REGISTER_FEE ? 'Not enough INJ for the 0.1 INJ fee'
		: undefined,
	)

	// The message builders (sdk-ts) load with the first press, not with the page.
	async function run() {
		const { bankToCw20Msg, cw20ToBankMsgs } = await import('../actions-msgs')
		const sender = wallet.injectiveAddress
		if (!sender || !base || !cw20) throw new Error('Enter an amount first.')
		return broadcast(toBank ? cw20ToBankMsgs(sender, cw20, base, register) : bankToCw20Msg(sender, denom, base))
	}
</script>

<Modal bind:open title="Convert {token.symbol} to {toBank ? 'bank' : 'CW20'}">
	<div class="flex flex-col gap-3">
		<AmountInput
			label="Amount"
			bind:amount
			{denom}
			decimals={token.decimals}
			tokenSelect={false}
			{balance}
			usd={base ? usdValue(denom, base) : undefined}
		/>
		<dl class="rows px-3">
			<div>
				<dt>
					You receive
					<InfoTip
						text={toBank
							? '1:1 through Injective’s CW20 adapter. Bank tokens work on Helix, over IBC and in transfers. Convert back any time.'
							: '1:1 through Injective’s CW20 adapter. Some CosmWasm apps take only the CW20 form. Convert back any time.'}
					/>
				</dt>
				<dd>{fmtRaw(base ?? 0n, token.decimals, token.decimals)} {token.symbol}</dd>
			</div>
			<div>
				<dt>{toBank ? 'Bank denom' : 'CW20 contract'}</dt>
				<dd class="truncate font-mono text-[11px]" title={toBank ? bankDenom : cw20}>{toBank ? `factory/…/${short(cw20, 8, 6)}` : short(cw20, 10, 6)}</dd>
			</div>
			{#if toBank && erc20 !== undefined}
				<div>
					<dt>ERC-20 on Injective EVM</dt>
					<dd>{#if erc20}<Address address={erc20} explorer />{:else}None yet{/if}</dd>
				</div>
			{/if}
		</dl>
		{#if register}
			<Notice tone="warning">First conversion of this token: the transaction also registers it (0.1 INJ, once).</Notice>
		{:else if toBank && checkFailed}
			<LoadError class="tile" what="the adapter’s record of this token" onretry={() => attempt++} />
		{/if}
		<TxButton
			label="Convert"
			{run}
			disabled={!!problem}
			disabledReason={problem}
			successTitle="Converted"
			onSuccess={() => {
				open = false
				ondone()
			}}
		/>
	</div>
</Modal>
