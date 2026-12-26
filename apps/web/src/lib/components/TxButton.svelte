<script lang="ts">
	import { Button, type ButtonSize, type ButtonVariant } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { txUrl } from '$lib/injective/config'
	import { toastFailure } from '$lib/injective/failure'
	import type { TxResult } from '$lib/injective/tx'
	import { toast, updateToast } from '$lib/stores/toasts.svelte'
	import { connected, openWalletPicker } from '$lib/wallet/wallet.svelte'
	import { cn } from '$lib/utils'

	// The button that sends a transaction: a form's (large, full width), or a smaller one in a title bar or a row. Without a
	// wallet it says "Connect wallet" (not in a side's colour) and opens the picker. Pressed, it shows "Confirm in wallet…" and a pending toast, then
	// a success toast with the explorer link (broadcast() and sendEvmTx() refresh balances themselves), or an error toast
	// with the reason (one that was sent and may still go through isn't called failed). A rejection in the wallet just
	// closes the pending toast.
	// Props: label, run () => Promise<TxResult>, disabled?, disabledReason? (shown instead of the label while disabled),
	// successTitle? (default "Transaction confirmed"), busyLabel? (default "Confirm in wallet…"), onSuccess?(result),
	// variant? (Button's; default 'default'), size? (Button's; default 'lg'), class?.
	interface Props {
		label: string
		run: () => Promise<TxResult>
		disabled?: boolean
		disabledReason?: string
		successTitle?: string
		busyLabel?: string
		onSuccess?: (result: TxResult) => void
		variant?: ButtonVariant
		size?: ButtonSize
		class?: string
	}
	let { label, run, disabled = false, disabledReason, successTitle = 'Transaction confirmed', busyLabel = 'Confirm in wallet…', onSuccess, variant = 'default', size = 'lg', class: className = '' }: Props = $props()

	let busy = $state(false)
	const ready = $derived(connected())
	const look = $derived(!ready && (variant === 'long' || variant === 'short') ? 'default' : variant)

	async function send() {
		if (!ready) return openWalletPicker()
		if (busy || disabled) return
		busy = true
		const id = toast({ kind: 'pending', title: label, body: 'Confirm in your wallet…' })
		try {
			const result = await run()
			updateToast(id, { kind: 'success', title: successTitle, href: txUrl(result.txHash) })
			onSuccess?.(result)
		} catch (err) {
			toastFailure(label, err, id)
		} finally {
			busy = false
		}
	}
</script>

<Button {size} variant={look} class={cn(size === 'lg' && 'w-full', className)} disabled={ready && (disabled || busy)} aria-busy={busy} onclick={send}>
	{#if busy}
		<Spinner class={size === 'lg' ? 'size-4' : 'size-3.5'} />{busyLabel}
	{:else if !ready}
		Connect wallet
	{:else if disabled && disabledReason}
		{disabledReason}
	{:else}
		{label}
	{/if}
</Button>
