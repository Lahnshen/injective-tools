<script lang="ts">
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import { fmtRaw, toBase } from '$lib/format'
	import { WINJ_DENOM, unwrapTx, wrapTx } from '$lib/features/wrap/winj'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { canSendEvm, sendEvmTx } from '$lib/injective/tx'
	import { balanceOf } from '$lib/stores/balances.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'

	// INJ ⇄ wINJ, 1:1, on Injective EVM (wINJ's deposit / withdraw). EVM wallets only. Max keeps the app's gas reserve
	// (GAS_RESERVE) when wrapping.
	// Props: bind:open, direction ('wrap' INJ → wINJ | 'unwrap' wINJ → INJ), ondone.
	let { open = $bindable(false), direction, ondone }: { open: boolean; direction: 'wrap' | 'unwrap'; ondone: () => void } = $props()

	let amount = $state('')
	$effect(() => {
		if (open) amount = ''
	})

	const wrap = $derived(direction === 'wrap')
	const from = $derived(wrap ? INJ_DENOM : WINJ_DENOM)
	const balance = $derived(balanceOf(from))
	const max = $derived(spendable(from, balance))
	const base = $derived(toBase(amount, INJ_DECIMALS))
	const evm = $derived(canSendEvm())
	const problem = $derived(
		!evm ? 'Needs an EVM wallet'
		: !base ? 'Enter an amount'
		: base > balance ? `Not enough ${wrap ? 'INJ' : 'wINJ'}`
		: undefined,
	)

	function run() {
		if (!base) throw new Error('Enter an amount first.')
		return sendEvmTx(wrap ? wrapTx(base) : unwrapTx(base))
	}
</script>

<Modal bind:open title={wrap ? 'Wrap INJ' : 'Unwrap wINJ'}>
	<div class="flex flex-col gap-3">
		<AmountInput
			label={wrap ? 'INJ to wrap' : 'wINJ to unwrap'}
			bind:amount
			denom={from}
			decimals={INJ_DECIMALS}
			tokenSelect={false}
			{balance}
			{max}
			note={wrap ? GAS_NOTE : undefined}
			usd={base ? usdValue(INJ_DENOM, base) : undefined}
		/>
		<dl class="rows px-3">
			<div>
				<dt>
					You receive
					<InfoTip text="wINJ is INJ’s ERC-20 form for EVM apps. 1 wINJ = 1 INJ, both ways." />
				</dt>
				<dd>{fmtRaw(base ?? 0n, INJ_DECIMALS, INJ_DECIMALS)} {wrap ? 'wINJ' : 'INJ'}</dd>
			</div>
		</dl>
		<TxButton
			label={wrap ? 'Wrap' : 'Unwrap'}
			{run}
			disabled={!!problem}
			disabledReason={problem}
			successTitle={wrap ? 'Wrapped' : 'Unwrapped'}
			onSuccess={() => {
				open = false
				ondone()
			}}
		/>
	</div>
</Modal>
